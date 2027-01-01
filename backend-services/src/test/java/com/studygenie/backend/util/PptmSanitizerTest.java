package com.studygenie.backend.util;

import com.studygenie.backend.exception.BadRequestException;
import org.junit.jupiter.api.Test;

import java.io.ByteArrayInputStream;
import java.io.ByteArrayOutputStream;
import java.nio.charset.StandardCharsets;
import java.util.HashMap;
import java.util.Map;
import java.util.zip.ZipEntry;
import java.util.zip.ZipInputStream;
import java.util.zip.ZipOutputStream;

import static org.junit.jupiter.api.Assertions.*;

class PptmSanitizerTest {

    private static byte[] buildZip(Map<String, byte[]> entries) throws Exception {
        ByteArrayOutputStream bos = new ByteArrayOutputStream();
        try (ZipOutputStream zos = new ZipOutputStream(bos)) {
            for (Map.Entry<String, byte[]> e : entries.entrySet()) {
                zos.putNextEntry(new ZipEntry(e.getKey()));
                zos.write(e.getValue());
                zos.closeEntry();
            }
        }
        return bos.toByteArray();
    }

    private static Map<String, String> readZipAsStrings(byte[] zipBytes) throws Exception {
        Map<String, String> out = new HashMap<>();
        try (ZipInputStream zis = new ZipInputStream(new ByteArrayInputStream(zipBytes))) {
            ZipEntry entry;
            while ((entry = zis.getNextEntry()) != null) {
                out.put(entry.getName(), new String(zis.readAllBytes(), StandardCharsets.UTF_8));
            }
        }
        return out;
    }

    @Test
    void sanitizeRemovesMacrosRewritesContentTypesAndRenamesToPptx() throws Exception {
        String contentTypes = """
                <?xml version="1.0" encoding="UTF-8"?>
                <Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">
                  <Default Extension="bin" ContentType="application/vnd.ms-office.vbaProject"/>
                  <Override PartName="/ppt/presentation.xml" ContentType="application/vnd.ms-powerpoint.presentation.macroEnabled.main+xml"/>
                  <Override PartName="/ppt/vbaProject.bin" ContentType="application/vnd.ms-office.vbaProject"/>
                </Types>
                """;
        String presRels = """
                <?xml version="1.0" encoding="UTF-8"?>
                <Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">
                  <Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/slide" Target="slides/slide1.xml"/>
                  <Relationship Id="rId2" Type="http://schemas.microsoft.com/office/2006/relationships/vbaProject" Target="vbaProject.bin"/>
                </Relationships>
                """;

        byte[] raw = buildZip(Map.of(
                "[Content_Types].xml", contentTypes.getBytes(StandardCharsets.UTF_8),
                "_rels/.rels", "<Relationships/>".getBytes(StandardCharsets.UTF_8),
                "ppt/presentation.xml", "<p:presentation/>".getBytes(StandardCharsets.UTF_8),
                "ppt/_rels/presentation.xml.rels", presRels.getBytes(StandardCharsets.UTF_8),
                "ppt/vbaProject.bin", "MALICIOUS_MACRO".getBytes(StandardCharsets.UTF_8),
                "ppt/vbaData.xml", "<vbaData/>".getBytes(StandardCharsets.UTF_8),
                "ppt/activeX/activeX1.xml", "<ax/>".getBytes(StandardCharsets.UTF_8)
        ));

        PptmSanitizer.SanitizedResult res = PptmSanitizer.sanitize(raw, "Lecture_01.pptm");

        assertTrue(res.macrosRemoved());
        assertEquals("Lecture_01.pptx", res.fileName());
        assertEquals(PptmSanitizer.PPTX_CONTENT_TYPE, res.contentType());

        Map<String, String> cleaned = readZipAsStrings(res.bytes());
        assertFalse(cleaned.containsKey("ppt/vbaProject.bin"));
        assertFalse(cleaned.containsKey("ppt/vbaData.xml"));
        assertFalse(cleaned.containsKey("ppt/activeX/activeX1.xml"));
        assertTrue(cleaned.get("[Content_Types].xml")
                .contains("application/vnd.openxmlformats-officedocument.presentationml.presentation.main+xml"));
        assertFalse(cleaned.get("[Content_Types].xml").contains("macroEnabled"));
        assertFalse(cleaned.get("[Content_Types].xml").contains("vbaProject"));
        assertFalse(cleaned.get("ppt/_rels/presentation.xml.rels").contains("vbaProject"));
        assertTrue(cleaned.get("ppt/_rels/presentation.xml.rels").contains("slides/slide1.xml"));
    }

    @Test
    void sanitizeRejectsEmbeddedExecutable() throws Exception {
        byte[] raw = buildZip(Map.of(
                "[Content_Types].xml", "<Types/>".getBytes(StandardCharsets.UTF_8),
                "_rels/.rels", "<Relationships/>".getBytes(StandardCharsets.UTF_8),
                "ppt/presentation.xml", "<p:presentation/>".getBytes(StandardCharsets.UTF_8),
                "ppt/embeddings/payload.exe", "MZ".getBytes(StandardCharsets.UTF_8)
        ));

        assertThrows(BadRequestException.class, () -> PptmSanitizer.sanitize(raw, "bad.pptm"));
    }

    @Test
    void sanitizeRejectsCorruptedBytes() {
        assertThrows(BadRequestException.class,
                () -> PptmSanitizer.sanitize("not a zip".getBytes(StandardCharsets.UTF_8), "corrupt.pptm"));
    }

    @Test
    void sanitizeRejectsNonOoxmlZip() throws Exception {
        byte[] raw = buildZip(Map.of("hello.txt", "world".getBytes(StandardCharsets.UTF_8)));
        assertThrows(BadRequestException.class, () -> PptmSanitizer.sanitize(raw, "fake.pptm"));
    }
}
