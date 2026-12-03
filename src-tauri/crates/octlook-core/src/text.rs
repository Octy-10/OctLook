//! Text files for the text viewer, read a page of lines at a time so files of
//! any size stay fluid: encoding detection (GBK and UTF-16 files are common on
//! Chinese Windows), a line index, and reads of whole lines.

use std::{
    fs::File,
    io::{Read, Seek, SeekFrom},
    path::Path,
};

use chardetng::EncodingDetector;
use encoding_rs::{Encoding, UTF_16BE, UTF_16LE};
use serde::Serialize;

use crate::{Error, Result};

/// Lines per page, the unit the viewer reads in.
pub const PAGE_LINES: u64 = 256;
/// Bytes the encoding is detected from.
const SAMPLE: usize = 64 << 10;
/// NUL bytes this early mean a binary file, not text in an unusual encoding.
const SNIFF: usize = 8 << 10;
/// Longer lines are cut: the WebView would freeze laying out a single line
/// megabytes long (inlined base64, minified code).
const LINE_LIMIT: usize = 10_000;
/// Bytes scanned at a time while indexing (even, so UTF-16 units never straddle two).
const CHUNK: usize = 1 << 20;

/// Where each page of lines starts, for reading the file a page at a time.
#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct TextIndex {
    pub encoding: &'static str,
    pub size: u64,
    pub lines: u64,
    pub page_lines: u64,
    /// Byte offset of line `page_lines × n`, for every page n.
    pub pages: Vec<u64>,
    /// Characters in the longest line as shown (cut lines included), roughly: counted in bytes.
    pub longest: u64,
}

#[derive(Serialize)]
pub struct Lines {
    pub lines: Vec<String>,
    /// Whether any line was cut at `LINE_LIMIT`.
    pub clipped: bool,
}

/// Detects the encoding of the file's opening bytes (`whole` when they are all of it); rejects binary files.
fn detect(sample: &[u8], whole: bool) -> Result<&'static Encoding> {
    let encoding = Encoding::for_bom(sample).map_or_else(
        || {
            let mut detector = EncodingDetector::new();
            detector.feed(sample, whole);
            detector.guess(None, true)
        },
        |(encoding, _)| encoding,
    );
    if encoding != UTF_16LE && encoding != UTF_16BE && memchr::memchr(0, &sample[..sample.len().min(SNIFF)]).is_some() {
        return Err(Error::Unsupported("这不是文本文件".into()));
    }
    Ok(encoding)
}

/// Fills `buf` from `file` as far as the file goes.
fn fill(file: &mut File, buf: &mut [u8]) -> std::io::Result<usize> {
    let mut n = 0;
    while n < buf.len() {
        match file.read(&mut buf[n..])? {
            0 => break,
            k => n += k,
        }
    }
    Ok(n)
}

/// Scans the whole file once for its line breaks.
pub fn index(path: &Path) -> Result<TextIndex> {
    let mut file = File::open(path)?;
    let size = file.metadata()?.len();
    let mut buf = vec![0; CHUNK];
    let mut filled = fill(&mut file, &mut buf)?;
    let encoding = detect(&buf[..filled.min(SAMPLE)], size <= SAMPLE as u64)?;
    // A UTF-16 line break is a 2-byte unit: 0A 00 (LE) or 00 0A (BE), the 0A at this parity.
    let (unit, at) = match encoding {
        e if e == UTF_16LE => (2, 0),
        e if e == UTF_16BE => (2, 1),
        _ => (1, 0),
    };

    let (mut lines, mut pages, mut line_start, mut longest, mut base) = (1, vec![0], 0, 0, 0);
    while filled > 0 {
        let chunk = &buf[..filled];
        for pos in memchr::memchr_iter(b'\n', chunk) {
            if unit == 2 && (pos % 2 != at || chunk.get(pos ^ 1) != Some(&0)) {
                continue; // a 0A byte inside some other character
            }
            let start = base + (pos - at + unit) as u64;
            longest = longest.max(start - line_start);
            if lines % PAGE_LINES == 0 {
                pages.push(start);
            }
            lines += 1;
            line_start = start;
        }
        base += filled as u64;
        if filled < CHUNK {
            break;
        }
        filled = fill(&mut file, &mut buf)?;
    }
    longest = longest.max(size - line_start) / unit as u64;
    Ok(TextIndex {
        encoding: encoding.name(),
        size,
        lines,
        page_lines: PAGE_LINES,
        pages,
        longest: longest.min(LINE_LIMIT as u64 + 32), // a cut line ends in a short note
    })
}

/// The lines between byte offsets `start` and `end` (line starts from a `TextIndex`), decoded and cut to `LINE_LIMIT`.
pub fn read_lines(path: &Path, start: u64, end: u64, encoding: &str) -> Result<Lines> {
    let encoding = Encoding::for_label(encoding.as_bytes()).unwrap_or(encoding_rs::UTF_8);
    let mut file = File::open(path)?;
    file.seek(SeekFrom::Start(start))?;
    let mut buf = Vec::new();
    file.take(end.saturating_sub(start)).read_to_end(&mut buf)?;
    let bom = if start == 0 { Encoding::for_bom(&buf).map_or(0, |(_, len)| len) } else { 0 };
    let (text, _) = encoding.decode_without_bom_handling(&buf[bom..]);

    let mut clipped = false;
    let lines = text
        .split('\n')
        .map(|line| {
            let line = line.strip_suffix('\r').unwrap_or(line);
            match line.char_indices().nth(LINE_LIMIT) {
                None => line.to_owned(),
                Some((cut, _)) => {
                    clipped = true;
                    let rest = thousands(line[cut..].chars().count());
                    format!("{} …（此行过长，已省略 {rest} 个字符）", &line[..cut])
                }
            }
        })
        .collect();
    Ok(Lines { lines, clipped })
}

/// The first `limit` bytes of a text file, decoded (for thumbnails).
pub fn head(path: &Path, limit: usize) -> Result<String> {
    let mut buf = Vec::new();
    File::open(path)?.take(limit as u64).read_to_end(&mut buf)?;
    let encoding = detect(&buf, buf.len() < limit)?;
    let bom = Encoding::for_bom(&buf).map_or(0, |(_, len)| len);
    Ok(encoding.decode_without_bom_handling(&buf[bom..]).0.into_owned())
}

/// `1234567` → `1,234,567`.
fn thousands(n: usize) -> String {
    let digits = n.to_string();
    let mut out = String::new();
    for (i, c) in digits.chars().enumerate() {
        if i > 0 && (digits.len() - i) % 3 == 0 {
            out.push(',');
        }
        out.push(c);
    }
    out
}

#[cfg(test)]
mod tests {
    use super::*;

    fn temp(name: &str, bytes: &[u8]) -> std::path::PathBuf {
        let path = std::env::temp_dir().join(format!("octlook-text-{name}"));
        std::fs::write(&path, bytes).unwrap();
        path
    }

    #[test]
    fn detects_utf8_gbk_and_utf16() {
        assert_eq!(detect("设计稿，一眼看透".as_bytes(), true).unwrap(), encoding_rs::UTF_8);
        let (gbk, _, _) = encoding_rs::GBK.encode("设计稿，一眼看透。这是一段较长的中文文本，用于编码识别");
        assert_eq!(detect(&gbk, true).unwrap(), encoding_rs::GBK);
        assert_eq!(detect(&[0xFF, 0xFE, b'h', 0], true).unwrap(), UTF_16LE);
    }

    #[test]
    fn rejects_binary() {
        assert!(detect(b"\x89PNG\r\n\x1a\n\0\0\0\rIHDR", true).is_err());
    }

    #[test]
    fn indexes_pages_and_reads_them_back() {
        let text: String = (0..600).map(|i| format!("line {i}\r\n")).collect();
        let path = temp("pages.txt", text.as_bytes());
        let index = index(&path).unwrap();
        assert_eq!((index.lines, index.pages.len()), (601, 3)); // the empty line after the last break counts
        let page = read_lines(&path, index.pages[1], index.pages[2], index.encoding).unwrap();
        assert_eq!((page.lines[0].as_str(), page.lines[255].as_str()), ("line 256", "line 511"));
    }

    #[test]
    fn indexes_utf16_by_whole_units() {
        // "上\n下": 上 is U+4E0A, whose low byte is 0A, a line break only by its look.
        let bytes: Vec<u8> = [0xFF, 0xFE].into_iter().chain("上\n下".encode_utf16().flat_map(u16::to_le_bytes)).collect();
        let path = temp("utf16.txt", &bytes);
        let index = index(&path).unwrap();
        assert_eq!(index.lines, 2);
        let all = read_lines(&path, 0, index.size, index.encoding).unwrap();
        assert_eq!(all.lines, ["上", "下"]);
    }

    #[test]
    fn cuts_long_lines() {
        let path = temp("long.txt", format!("short\n{}", "x".repeat(LINE_LIMIT + 1234)).as_bytes());
        let lines = read_lines(&path, 0, u64::MAX, "UTF-8").unwrap();
        assert!(lines.clipped);
        assert!(lines.lines[1].ends_with("已省略 1,234 个字符）"));
        assert_eq!(index(&path).unwrap().longest, LINE_LIMIT as u64 + 32);
    }
}
