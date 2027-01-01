package com.studygenie.backend.util;

import com.studygenie.backend.exception.BadRequestException;
import org.springframework.web.multipart.MultipartFile;

import java.io.ByteArrayInputStream;
import java.io.ByteArrayOutputStream;
import java.io.File;
import java.io.IOException;
import java.io.InputStream;
import java.nio.charset.StandardCharsets;
import java.nio.file.Files;
import java.util.HashSet;
import java.util.List;
import java.util.Locale;
import java.util.Set;
import java.util.regex.Pattern;
import java.util.zip.ZipEntry;
import java.util.zip.ZipInputStream;
import java.util.zip.ZipOutputStream;

/**
 * Validates OOXML .pptm archives and rebuilds them as clean macro-free .pptx files
 * before storing bytes in the database or forwarding them to the AI Engine.
 */
public final class PptmSanitizer {

    public static final String PPTX_CONTENT_TYPE =
            "application/vnd.openxmlformats-officedocument.presentationml.presentation";
    private static final String PPTM_MAIN_CONTENT_TYPE =
            "application/vnd.ms-powerpoint.presentation.macroEnabled.main+xml";
    private static final String PPTX_MAIN_CONTENT_TYPE =
            "application/vnd.openxmlformats-officedocument.presentationml.presentation.main+xml";

    private static final int MAX_ZIP_ENTRIES = 2000;
    private static final long MAX_UNCOMPRESSED_BYTES = 200L * 1024L * 1024L;
    private static final int MAX_COMPRESSION_RATIO = 100;

    private static final Set<String> REQUIRED_PARTS = Set.of(
            "[Content_Types].xml",
            "_rels/.rels",
            "ppt/presentation.xml"
    );

    private static final List<String> FORBIDDEN_EXTENSIONS = List.of(
            ".exe", ".dll", ".bat", ".cmd", ".ps1", ".vbs", ".js", ".jse", ".scr", ".msi", ".com", ".pif", ".hta"
    );

    private static final Pattern MACRO_REL_PATTERN = Pattern.compile(
            "<Relationship\\b[^>]*?(?:vbaProject|vbaData|activeX)[^>]*?/?>\\s*",
            Pattern.CASE_INSENSITIVE | Pattern.DOTALL
    );

    private static final Pattern MACRO_CONTENT_TYPE_OVERRIDE_PATTERN = Pattern.compile(
            "<Override\\b[^>]*?(?:vbaProject|vbaData|activeX)[^>]*?/?>\\s*",
            Pattern.CASE_INSENSITIVE | Pattern.DOTALL
    );

    private static final Pattern MACRO_CONTENT_TYPE_DEFAULT_PATTERN = Pattern.compile(
            "<Default\\b[^>]*?Extension=\"bin\"[^>]*?/?>\\s*",
            Pattern.CASE_INSENSITIVE | Pattern.DOTALL
    );

    private PptmSanitizer() {
    }

    public record SanitizedResult(
            byte[] bytes,
            String fileName,
            String contentType,
            boolean macrosRemoved
    ) {
    }

    public static boolean isPptm(String fileName) {
        if (fileName == null) {
            return false;
        }
        return fileName.trim().toLowerCase(Locale.ROOT).endsWith(".pptm");
    }

    public static String inferContentType(String fileName, String providedContentType) {
        if (providedContentType != null && !providedContentType.isBlank()
                && !providedContentType.equalsIgnoreCase("application/octet-stream")) {
            return providedContentType;
        }
        String lower = fileName != null ? fileName.trim().toLowerCase(Locale.ROOT) : "";
        if (lower.endsWith(".pptx") || lower.endsWith(".pptm")) {
            return PPTX_CONTENT_TYPE;
        }
        if (lower.endsWith(".ppt") || lower.endsWith(".pps")) {
            return "application/vnd.ms-powerpoint";
        }
        if (lower.endsWith(".docx")) {
            return "application/vnd.openxmlformats-officedocument.wordprocessingml.document";
        }
        if (lower.endsWith(".doc")) {
            return "application/msword";
        }
        if (lower.endsWith(".txt") || lower.endsWith(".md")) {
            return "text/plain";
        }
        if (lower.endsWith(".csv")) {
            return "text/csv";
        }
        return "application/pdf";
    }

    public static SanitizedResult sanitize(byte[] rawBytes, String originalFilename) {
        if (rawBytes == null || rawBytes.length == 0) {
            throw new BadRequestException("PowerPoint (.pptm) file is empty.");
        }

        Set<String> seenEntries = new HashSet<>();
        ByteArrayOutputStream outBuf = new ByteArrayOutputStream(Math.max(1024, rawBytes.length));
        boolean macrosRemoved = false;
        int entryCount = 0;
        long totalUncompressed = 0L;

        try (ZipInputStream zis = new ZipInputStream(new ByteArrayInputStream(rawBytes));
             ZipOutputStream zos = new ZipOutputStream(outBuf)) {

            ZipEntry entry;
            byte[] copyBuf = new byte[8192];
            while ((entry = zis.getNextEntry()) != null) {
                entryCount++;
                if (entryCount > MAX_ZIP_ENTRIES) {
                    throw new BadRequestException("Presentation archive contains too many entries.");
                }

                String name = entry.getName().replace('\\', '/');
                String lower = name.toLowerCase(Locale.ROOT);
                seenEntries.add(name);

                if (isForbiddenExecutable(lower)) {
                    throw new BadRequestException("Presentation contains a forbidden embedded executable file.");
                }

                // Read entry bytes safely with uncompressed-size & zip-bomb guard
                ByteArrayOutputStream entryOut = new ByteArrayOutputStream();
                int read;
                long entryUncompressed = 0L;
                while ((read = zis.read(copyBuf)) != -1) {
                    entryUncompressed += read;
                    totalUncompressed += read;
                    if (totalUncompressed > MAX_UNCOMPRESSED_BYTES) {
                        throw new BadRequestException("Presentation uncompressed size exceeds safe limits.");
                    }
                    entryOut.write(copyBuf, 0, read);
                }

                long compressedSize = entry.getCompressedSize();
                if (compressedSize > 0 && (entryUncompressed / compressedSize) > MAX_COMPRESSION_RATIO) {
                    throw new BadRequestException("Presentation archive compression ratio exceeds safe limits.");
                }

                if (isMacroPart(lower)) {
                    macrosRemoved = true;
                    continue;
                }

                byte[] entryBytes = entryOut.toByteArray();
                if (name.equals("[Content_Types].xml")) {
                    entryBytes = cleanContentTypesXml(entryBytes);
                } else if (lower.endsWith(".rels")) {
                    entryBytes = cleanRelsXml(entryBytes);
                }

                ZipEntry cleanEntry = new ZipEntry(name);
                zos.putNextEntry(cleanEntry);
                if (!entry.isDirectory() && entryBytes.length > 0) {
                    zos.write(entryBytes);
                }
                zos.closeEntry();
            }
        } catch (BadRequestException ex) {
            throw ex;
        } catch (IOException | IllegalArgumentException ex) {
            throw new BadRequestException("Invalid or corrupted PowerPoint (.pptm) file: " + ex.getMessage());
        }

        if (seenEntries.isEmpty() || !seenEntries.containsAll(REQUIRED_PARTS)) {
            throw new BadRequestException("Uploaded .pptm file is not a valid OOXML PowerPoint presentation.");
        }

        String cleanedName = renameToPptx(originalFilename);
        return new SanitizedResult(outBuf.toByteArray(), cleanedName, PPTX_CONTENT_TYPE, macrosRemoved);
    }

    public static MultipartFile wrapAsMultipartFile(SanitizedResult result) {
        return new SanitizedMultipartFile(result.bytes(), result.fileName(), result.contentType());
    }

    private static boolean isMacroPart(String lowerName) {
        return lowerName.contains("vbaproject.bin")
                || lowerName.contains("vbadata.xml")
                || lowerName.contains("activex/");
    }

    private static boolean isForbiddenExecutable(String lowerName) {
        for (String ext : FORBIDDEN_EXTENSIONS) {
            if (lowerName.endsWith(ext) && (lowerName.contains("embeddings/") || !lowerName.endsWith(".xml"))) {
                return true;
            }
        }
        return false;
    }

    private static byte[] cleanContentTypesXml(byte[] xmlBytes) {
        String xml = new String(xmlBytes, StandardCharsets.UTF_8);
        xml = xml.replace(PPTM_MAIN_CONTENT_TYPE, PPTX_MAIN_CONTENT_TYPE);
        xml = MACRO_CONTENT_TYPE_OVERRIDE_PATTERN.matcher(xml).replaceAll("");
        xml = MACRO_CONTENT_TYPE_DEFAULT_PATTERN.matcher(xml).replaceAll("");
        return xml.getBytes(StandardCharsets.UTF_8);
    }

    private static byte[] cleanRelsXml(byte[] xmlBytes) {
        String xml = new String(xmlBytes, StandardCharsets.UTF_8);
        xml = MACRO_REL_PATTERN.matcher(xml).replaceAll("");
        return xml.getBytes(StandardCharsets.UTF_8);
    }

    private static String renameToPptx(String originalFilename) {
        if (originalFilename == null || originalFilename.isBlank()) {
            return "presentation.pptx";
        }
        String trimmed = originalFilename.trim();
        if (trimmed.toLowerCase(Locale.ROOT).endsWith(".pptm")) {
            return trimmed.substring(0, trimmed.length() - 5) + ".pptx";
        }
        return trimmed + ".pptx";
    }

    private static final class SanitizedMultipartFile implements MultipartFile {
        private final byte[] bytes;
        private final String fileName;
        private final String contentType;

        private SanitizedMultipartFile(byte[] bytes, String fileName, String contentType) {
            this.bytes = bytes;
            this.fileName = fileName;
            this.contentType = contentType;
        }

        @Override public String getName() { return "file"; }
        @Override public String getOriginalFilename() { return fileName; }
        @Override public String getContentType() { return contentType; }
        @Override public boolean isEmpty() { return bytes.length == 0; }
        @Override public long getSize() { return bytes.length; }
        @Override public byte[] getBytes() { return bytes; }
        @Override public InputStream getInputStream() { return new ByteArrayInputStream(bytes); }

        @Override
        public void transferTo(File dest) throws IOException {
            Files.write(dest.toPath(), bytes);
        }

        @Override
        public void transferTo(java.nio.file.Path dest) throws IOException {
            Files.write(dest, bytes);
        }
    }
}
