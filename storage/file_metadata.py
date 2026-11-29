"""Shared file flags and extension classifications."""

SF_DATALESS = 0x40000000
QUICKTIME_EXTENSIONS = {".mov", ".mp4", ".m4v"}
FILE_FORMATS = {
    "Video": QUICKTIME_EXTENSIONS | {".avi", ".mkv", ".webm", ".mpg", ".mpeg", ".mts", ".m2ts", ".3gp"},
    "Audio": {".wav", ".mp3", ".m4a", ".aac", ".flac", ".aiff", ".aif", ".ogg", ".opus", ".caf"},
    "Photos and Images": {".jpg", ".jpeg", ".png", ".heic", ".heif", ".gif", ".webp", ".tiff", ".raw", ".dng", ".svg"},
    "Documents and Projects": {".pdf", ".doc", ".docx", ".txt", ".rtf", ".pages", ".key", ".ppt", ".pptx", ".xls", ".xlsx", ".csv", ".numbers", ".md"},
    "Applications and Installers": {".app", ".pkg", ".mpkg", ".installer"},
    "Archives and Disk Images": {".zip", ".tar", ".gz", ".bz2", ".7z", ".rar", ".dmg", ".iso", ".sparsebundle"},
}
FORMAT_KIND = {extension: kind for kind, extensions in FILE_FORMATS.items() for extension in extensions}


def is_local(info):
    return not getattr(info, "st_flags", 0) & SF_DATALESS


FILE_GROUPS = [
    ('Video', 'Movies and clips', ' '.join(ext[1:] for ext in sorted(FILE_FORMATS["Video"]))),
    ('Audio', 'Compressed audio', 'mp3 m4a aac opus ogg'),
    ('Audio', 'Lossless and uncompressed audio', 'wav flac aif aiff alac caf'),
    ('Photos and Images', 'Raster images', 'jpg jpeg png heic heif webp gif tiff tif bmp avif'),
    ('Photos and Images', 'Camera raw', 'raw dng cr2 cr3 nef arw raf'),
    ('Photos and Images', 'Vector images', 'svg'),
    ('Documents and Projects', 'PDFs', 'pdf'),
    ('Documents and Projects', 'Text and word processing', 'txt md rtf doc docx pages odt'),
    ('Documents and Projects', 'Spreadsheets and tabular data', 'xls xlsx numbers csv tsv ods'),
    ('Documents and Projects', 'Presentations', 'ppt pptx key odp'),
    ('Documents and Projects', 'Design and publishing', 'psd ai fig indd'),
    ('Applications and Installers', 'Installer packages', 'pkg mpkg installer'),
    ('Archives and Disk Images', 'Compressed archives', 'zip gz tgz tar bz2 7z rar xz'),
    ('Archives and Disk Images', 'Disk images', 'dmg iso img sparseimage'),
    ('Developer Files', 'Source and scripts', 'py js jsx tsx swift sh c cc cpp rs go html css'),
    ('Developer Files', 'Data and configuration', 'json xml yaml yml toml plist sql sqlite sqlite3 db'),
]
TAXONOMY = {f'.{extension}': (kind, subtype) for kind, subtype, extensions in FILE_GROUPS
            for extension in extensions.split()}


def classify(path):
    extension = path.suffix.lower()
    if extension in TAXONOMY:
        kind, subtype = TAXONOMY[extension]
        return kind, subtype, extension[1:]
    if extension in FORMAT_KIND:
        return FORMAT_KIND[extension], 'Other', extension[1:]
    return 'Other', 'Unclassified', None
