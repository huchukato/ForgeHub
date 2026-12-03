"""Book parsing (EPUB/PDF) into TTS segments + M4B stitching.

EPUB is parsed with the stdlib (zipfile + html.parser) — no extra deps.
PDF needs pymupdf. Segments are ~3000-char blocks on paragraph/sentence
boundaries, sized for the audiobook worker (max 8000 chars/job) and the
look-ahead playlist (~1-2 minutes of audio each).
"""

import html.parser
import io
import re
import subprocess
import tempfile
import zipfile
from pathlib import Path
from xml.etree import ElementTree

_MAX_SEGMENT_CHARS = 3000


class _HTMLText(html.parser.HTMLParser):
    """Extracts plain text, keeping paragraph breaks."""

    _BLOCK = {"p", "div", "br", "h1", "h2", "h3", "h4", "h5", "h6", "li", "tr", "blockquote"}
    _SKIP = {"script", "style", "head", "title"}

    def __init__(self):
        super().__init__(convert_charrefs=True)
        self.parts: list[str] = []
        self._skip_depth = 0

    def handle_starttag(self, tag, attrs):
        if tag in self._SKIP:
            self._skip_depth += 1
        elif tag in self._BLOCK:
            self.parts.append("\n\n")

    def handle_endtag(self, tag):
        if tag in self._SKIP and self._skip_depth:
            self._skip_depth -= 1
        elif tag in self._BLOCK:
            self.parts.append("\n\n")

    def handle_data(self, data):
        if not self._skip_depth and data.strip():
            self.parts.append(data)

    def text(self) -> str:
        raw = "".join(self.parts)
        raw = re.sub(r"[ \t\u00a0]+", " ", raw)
        raw = re.sub(r" ?\n ?", "\n", raw)
        raw = re.sub(r"\n{3,}", "\n\n", raw)
        return raw.strip()


def _clean(text: str) -> str:
    """Strip page headers/footers noise and normalize whitespace."""
    text = re.sub(r"-\n(?=\w)", "", text)
    text = re.sub(r"[ \t\u00a0]+", " ", text)
    text = re.sub(r"\n(?!\n)", " ", text)
    text = re.sub(r"\n{3,}", "\n\n", text)
    return text.strip()


def detect_book_type(data: bytes, filename: str) -> str:
    """Sniff the payload: %PDF magic for PDF, zip+container for EPUB.
    Falls back to the extension for odd layouts (.kepub, .ibooks…)."""
    if data[:5] == b"%PDF-":
        return "pdf"
    if zipfile.is_zipfile(io.BytesIO(data)):
        try:
            with zipfile.ZipFile(io.BytesIO(data)) as zf:
                names = set(zf.namelist())
                if {"META-INF/container.xml", "mimetype"} & names:
                    return "epub"
        except Exception:
            pass
    if Path(filename).suffix.lower() in (".epub", ".kepub", ".ibooks", ".iba"):
        return "epub"
    return ""


# ── EPUB ──────────────────────────────────────────────────────────────────────

_CN = "{urn:oasis:names:tc:opendocument:xmlns:container}"
_OPF = "{http://www.idpf.org/2007/opf}"
_DC = "{http://purl.org/dc/elements/1.1/}"


def parse_epub(path: str | Path) -> tuple[str, list[dict]]:
    """Returns (book_title, chapters) — chapters: [{title, text}].
    Accepts .epub zips AND uncompressed epub directories (Apple Books
    exports a folder with a .epub suffix containing mimetype/META-INF/OEBPS)."""
    p = Path(path)
    if p.is_dir():
        read = lambda name: (p / name).read_bytes()
        zf = None
    else:
        zf = zipfile.ZipFile(path)
        read = zf.read
    try:
        container = ElementTree.fromstring(read("META-INF/container.xml"))
        rootfile = container.find(f"./{_CN}rootfiles/{_CN}rootfile")
        opf_path = rootfile.get("full-path")
        opf = ElementTree.fromstring(read(opf_path))
        opf_dir = "/".join(opf_path.split("/")[:-1])

        title_el = opf.find(f".//{_DC}title")
        book_title = (title_el.text or "").strip() if title_el is not None else Path(path).stem

        manifest = {}
        for item in opf.findall(f"./{_OPF}manifest/{_OPF}item"):
            manifest[item.get("id")] = item.get("href")

        chapters = []
        for idref in opf.findall(f"./{_OPF}spine/{_OPF}itemref"):
            href = manifest.get(idref.get("idref"))
            if not href:
                continue
            full = f"{opf_dir}/{href}" if opf_dir else href
            full = re.sub(r"^[./]+", "", full.replace("%20", " "))
            try:
                raw = read(full)
            except (KeyError, FileNotFoundError):
                continue
            parser = _HTMLText()
            parser.feed(raw.decode("utf-8", errors="ignore"))
            text = _clean(parser.text())
            if len(text) < 200:  # cover / nav / toc pages
                continue
            m = re.search(r"^(.{0,80}?)[\n.!?]", text)
            doc_title = m.group(1).strip() if m and len(m.group(1).strip()) > 3 else f"Sezione {len(chapters) + 1}"
            chapters.append({"title": doc_title, "text": text})
    finally:
        if zf is not None:
            zf.close()
    return book_title, chapters


# ── PDF ───────────────────────────────────────────────────────────────────────

def parse_pdf(path: str | Path) -> tuple[str, list[dict]]:
    import pymupdf

    doc = pymupdf.open(path)
    book_title = (doc.metadata.get("title") or "").strip()
    if len(book_title) < 4:
        book_title = Path(path).stem
    toc = doc.get_toc(simple=True)  # [[level, title, page], ...]

    if toc:
        chapters = []
        for i, (level, title, page) in enumerate(toc):
            if level > 1:
                continue
            start = page - 1
            end = toc[i + 1][2] - 1 if i + 1 < len(toc) else doc.page_count
            if end <= start:
                continue
            text = _clean("\n".join(doc.load_page(p).get_text() for p in range(start, end)))
            if len(text) >= 200:
                chapters.append({"title": title.strip(), "text": text})
        if chapters:
            return book_title, chapters

    # No TOC: pseudo-chapters of ~12 pages
    chapters = []
    per = 12
    for start in range(0, doc.page_count, per):
        text = _clean("\n".join(doc.load_page(p).get_text() for p in range(start, min(start + per, doc.page_count))))
        if len(text) >= 200:
            n = len(chapters) + 1
            chapters.append({"title": f"Parte {n}", "text": text})
    return book_title, chapters


# ── Segmentation ──────────────────────────────────────────────────────────────

_SENT_RE = re.compile(r"(?<=[.!?…»])\s+")


def segment_text(text: str, max_chars: int = _MAX_SEGMENT_CHARS) -> list[str]:
    """Split into paragraph/sentence-boundary blocks under max_chars."""
    paragraphs = [p.strip() for p in re.split(r"\n{2,}", text) if p.strip()]
    segments, cur = [], ""
    for para in paragraphs:
        if len(para) > max_chars:
            for piece in _hard_split(para, max_chars):
                if cur:
                    segments.append(cur)
                    cur = ""
                segments.append(piece)
            continue
        if len(cur) + len(para) + 2 <= max_chars or not cur:
            cur = f"{cur}\n\n{para}".strip()
        else:
            segments.append(cur)
            cur = para
    if cur:
        segments.append(cur)
    return segments


def _hard_split(para: str, max_chars: int) -> list[str]:
    sentences = _SENT_RE.split(para)
    out, cur = [], ""
    for s in sentences:
        s = s.strip()
        if not s:
            continue
        if len(cur) + len(s) + 1 <= max_chars or not cur:
            cur = f"{cur} {s}".strip()
        else:
            out.append(cur)
            cur = s
        while len(cur) > max_chars * 1.5:
            cut = cur.rfind(" ", 0, max_chars)
            cut = cut if cut > max_chars // 2 else max_chars
            out.append(cur[:cut].strip())
            cur = cur[cut:].strip()
    if cur:
        out.append(cur)
    return out


def build_segments(chapters: list[dict]) -> list[dict]:
    """Flatten chapters into ordered segments: [{index, chapter_index, chapter_title, text, chars}]."""
    segments = []
    for ci, ch in enumerate(chapters):
        for piece in segment_text(ch["text"]):
            segments.append({
                "index": len(segments),
                "chapter_index": ci,
                "chapter_title": ch["title"],
                "text": piece,
                "chars": len(piece),
            })
    return segments


# ── M4B stitching ─────────────────────────────────────────────────────────────

def _ffprobe_duration(path: str | Path) -> float:
    out = subprocess.run(
        ["ffprobe", "-v", "error", "-show_entries", "format=duration", "-of", "csv=p=0", str(path)],
        capture_output=True, text=True, check=True,
    )
    return float(out.stdout.strip())


def stitch_m4b(segment_files: list[str], chapter_titles: list[str], book_title: str,
               ffmpeg_bin: str, outputs_dir: Path) -> Path:
    """Concat segment audio files (in outputs/) into an M4B with chapter markers.

    segment_files: output filenames in order; chapter_titles: parallel list with
    the chapter title of each segment (consecutive equal titles merge into one
    audiobook chapter).
    """
    paths = [outputs_dir / f for f in segment_files]
    for p in paths:
        if not p.is_file():
            raise FileNotFoundError(f"segment missing: {p.name}")

    durations = [_ffprobe_duration(p) for p in paths]

    # FFMETADATA: merge consecutive segments sharing a chapter title
    chapters, t = [], 0.0
    for title, dur in zip(chapter_titles, durations):
        title = title or f"Parte {len(chapters) + 1}"
        if chapters and chapters[-1]["title"] == title:
            chapters[-1]["end"] = t + dur
        else:
            chapters.append({"title": title, "start": t, "end": t + dur})
        t += dur

    meta_lines = [";FFMETADATA1", f"title={book_title}"]
    for ch in chapters:
        meta_lines += ["[CHAPTER]", "TIMEBASE=1/1000", f"START={int(ch['start'] * 1000)}",
                       f"END={int(ch['end'] * 1000)}", f"title={ch['title']}"]
    list_lines = "\n".join(f"file '{p.resolve()}'" for p in paths)

    with tempfile.TemporaryDirectory() as tmp:
        meta_path = Path(tmp) / "chapters.txt"
        meta_path.write_text("\n".join(meta_lines), encoding="utf-8")
        list_path = Path(tmp) / "list.txt"
        list_path.write_text(list_lines, encoding="utf-8")
        out_path = Path(tmp) / "book.m4b"
        subprocess.run(
            [ffmpeg_bin, "-hide_banner", "-loglevel", "error", "-y",
             "-f", "concat", "-safe", "0", "-i", str(list_path),
             "-i", str(meta_path), "-map_metadata", "1", "-map_chapters", "1",
             "-c:a", "aac", "-b:a", "64k", "-ac", "1",
             "-movflags", "+faststart", str(out_path)],
            check=True,
        )
        data = out_path.read_bytes()

    from forgehub_backend.files import _store_output

    name = re.sub(r"[^\w.-]+", "_", book_title).strip("_") or "audiobook"
    return _store_output(f"{name}.m4b", data)
