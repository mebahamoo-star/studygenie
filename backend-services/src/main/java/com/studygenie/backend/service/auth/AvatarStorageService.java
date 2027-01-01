package com.studygenie.backend.service.auth;

import com.studygenie.backend.exception.BadRequestException;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.stereotype.Service;
import org.springframework.web.multipart.MultipartFile;

import java.io.IOException;
import java.net.URI;
import java.net.http.HttpClient;
import java.net.http.HttpRequest;
import java.net.http.HttpResponse;
import java.nio.file.Files;
import java.nio.file.Path;
import java.nio.file.Paths;
import java.time.Duration;
import java.util.Locale;
import java.util.Map;

/**
 * Uploads and deletes user profile avatars in Supabase Storage ("avatars" bucket).
 * Uses the backend-only SUPABASE_SERVICE_ROLE_KEY (never exposed to the frontend).
 */
@Service
public class AvatarStorageService {

    private static final Logger log = LoggerFactory.getLogger(AvatarStorageService.class);

    public static final long MAX_AVATAR_BYTES = 5L * 1024L * 1024L;

    private static final Map<String, String> ALLOWED_CONTENT_TYPES = Map.of(
            "image/png", "png",
            "image/jpeg", "jpg",
            "image/jpg", "jpg",
            "image/webp", "webp"
    );

    public record StoredAvatar(String publicUrl, String objectPath) {}

    public interface StorageTransport {
        int upload(String url, String serviceRoleKey, String contentType, byte[] bytes) throws IOException, InterruptedException;
        int delete(String url, String serviceRoleKey) throws IOException, InterruptedException;
    }

    private static final String LOCAL_PREFIX = "local:";

    private final String supabaseUrl;
    private final String serviceRoleKey;
    private final String bucket;
    private final Path localStorageRoot;
    private final StorageTransport transport;

    @Autowired
    public AvatarStorageService(
            @Value("${supabase.url:}") String supabaseUrl,
            @Value("${supabase.service-role-key:}") String serviceRoleKey,
            @Value("${supabase.storage.avatars-bucket:avatars}") String bucket,
            @Value("${app.avatars.local-dir:uploads/avatars}") String localDir) {
        this(supabaseUrl, serviceRoleKey, bucket, localDir, defaultTransport());
    }

    public AvatarStorageService(
            String supabaseUrl,
            String serviceRoleKey,
            String bucket,
            StorageTransport transport) {
        this(supabaseUrl, serviceRoleKey, bucket, "uploads/avatars", transport);
    }

    public AvatarStorageService(
            String supabaseUrl,
            String serviceRoleKey,
            String bucket,
            String localDir,
            StorageTransport transport) {
        this.supabaseUrl = stripTrailingSlash(supabaseUrl);
        this.serviceRoleKey = serviceRoleKey != null ? serviceRoleKey.trim() : "";
        this.bucket = (bucket != null && !bucket.isBlank()) ? bucket.trim() : "avatars";
        this.localStorageRoot = Paths.get(localDir != null && !localDir.isBlank() ? localDir : "uploads/avatars").toAbsolutePath().normalize();
        this.transport = transport;
    }

    public StoredAvatar storeAvatar(Long userId, MultipartFile file) {
        if (file == null || file.isEmpty()) {
            throw new BadRequestException("Please choose an image file to upload.");
        }
        if (file.getSize() > MAX_AVATAR_BYTES) {
            throw new BadRequestException("Image file size must be 5 MB or less.");
        }

        String contentType = file.getContentType() != null
                ? file.getContentType().toLowerCase(Locale.ROOT).trim()
                : "";
        String ext = ALLOWED_CONTENT_TYPES.get(contentType);
        if (ext == null) {
            throw new BadRequestException("Only PNG, JPG, and WebP images are allowed.");
        }

        byte[] bytes;
        try {
            bytes = file.getBytes();
        } catch (IOException ex) {
            throw new BadRequestException("Could not read uploaded image file.");
        }

        if (!hasValidImageMagicBytes(bytes, bytes.length, ext)) {
            throw new BadRequestException("The uploaded file is not a valid PNG, JPG, or WebP image.");
        }

        if (supabaseUrl.isBlank() || serviceRoleKey.isBlank()) {
            return storeLocally(userId, ext, bytes);
        }

        String objectPath = userId + "/avatar-" + System.currentTimeMillis() + "." + ext;
        String uploadEndpoint = supabaseUrl + "/storage/v1/object/" + bucket + "/" + objectPath;

        try {
            int status = transport.upload(uploadEndpoint, serviceRoleKey, contentType, bytes);
            if (status < 200 || status >= 300) {
                log.error("Supabase Storage upload failed with HTTP status {} for bucket '{}' and path '{}'",
                        status, bucket, objectPath);
                throw new BadRequestException("Unable to upload profile photo to storage right now. Please try again.");
            }
        } catch (InterruptedException ex) {
            Thread.currentThread().interrupt();
            log.error("Supabase Storage upload interrupted for user {}", userId);
            throw new BadRequestException("Profile photo upload was interrupted. Please try again.");
        } catch (IOException ex) {
            log.error("Supabase Storage upload I/O error for user {}: {}", userId, ex.getMessage());
            throw new BadRequestException("Could not connect to storage service. Please try again.");
        }

        String publicUrl = supabaseUrl + "/storage/v1/object/public/" + bucket + "/" + objectPath;
        return new StoredAvatar(publicUrl, objectPath);
    }

    private StoredAvatar storeLocally(Long userId, String ext, byte[] bytes) {
        String filename = "avatar-" + System.currentTimeMillis() + "." + ext;
        try {
            Path userDir = localStorageRoot.resolve(String.valueOf(userId)).normalize();
            if (!userDir.startsWith(localStorageRoot)) {
                throw new BadRequestException("Invalid user path for avatar storage.");
            }
            Files.createDirectories(userDir);
            Path target = userDir.resolve(filename).normalize();
            Files.write(target, bytes);
            String publicUrl = "/api/users/avatars/" + userId + "/" + filename;
            String objectPath = LOCAL_PREFIX + userId + "/" + filename;
            log.info("Stored avatar locally for user {} at {}", userId, target);
            return new StoredAvatar(publicUrl, objectPath);
        } catch (IOException ex) {
            log.error("Failed to save avatar locally for user {}: {}", userId, ex.getMessage(), ex);
            throw new BadRequestException("Could not save profile photo. Please try again.");
        }
    }

    public byte[] loadLocalAvatar(Long userId, String filename) {
        if (userId == null || filename == null || filename.isBlank()
                || filename.contains("..") || filename.contains("/") || filename.contains("\\")) {
            return null;
        }
        try {
            Path target = localStorageRoot.resolve(String.valueOf(userId)).resolve(filename).normalize();
            if (!target.startsWith(localStorageRoot) || !Files.isRegularFile(target)) {
                return null;
            }
            return Files.readAllBytes(target);
        } catch (IOException ex) {
            log.warn("Failed to read local avatar {}/{}: {}", userId, filename, ex.getMessage());
            return null;
        }
    }

    public String detectMediaType(String filename) {
        if (filename == null) return "application/octet-stream";
        String lower = filename.toLowerCase(Locale.ROOT);
        if (lower.endsWith(".png")) return "image/png";
        if (lower.endsWith(".webp")) return "image/webp";
        return "image/jpeg";
    }

    public void deleteAvatar(String objectPath) {
        if (objectPath == null || objectPath.isBlank()) {
            return;
        }
        if (objectPath.startsWith(LOCAL_PREFIX)) {
            String rel = objectPath.substring(LOCAL_PREFIX.length());
            if (!rel.contains("..")) {
                try {
                    Path target = localStorageRoot.resolve(rel).normalize();
                    if (target.startsWith(localStorageRoot)) {
                        Files.deleteIfExists(target);
                    }
                } catch (IOException ex) {
                    log.warn("Failed to delete local avatar '{}': {}", rel, ex.getMessage());
                }
            }
            return;
        }
        if (supabaseUrl.isBlank() || serviceRoleKey.isBlank()) {
            return;
        }
        String sanitized = objectPath.startsWith("/") ? objectPath.substring(1) : objectPath;
        if (sanitized.contains("..")) {
            return;
        }
        String deleteEndpoint = supabaseUrl + "/storage/v1/object/" + bucket + "/" + sanitized;
        try {
            int status = transport.delete(deleteEndpoint, serviceRoleKey);
            if (status < 200 || status >= 300) {
                log.warn("Supabase Storage delete returned HTTP status {} for path '{}'", status, sanitized);
            }
        } catch (InterruptedException ex) {
            Thread.currentThread().interrupt();
            log.warn("Supabase Storage delete interrupted for path '{}'", sanitized);
        } catch (IOException ex) {
            log.warn("Supabase Storage delete failed for path '{}': {}", sanitized, ex.getMessage());
        }
    }

    private void ensureConfigured() {
        if (supabaseUrl.isBlank() || serviceRoleKey.isBlank()) {
            log.error("Supabase Storage is not configured: missing SUPABASE_URL or SUPABASE_SERVICE_ROLE_KEY");
            throw new IllegalStateException("Profile photo storage is not configured on the server.");
        }
    }

    private static String stripTrailingSlash(String value) {
        if (value == null) return "";
        String trimmed = value.trim();
        while (trimmed.endsWith("/")) {
            trimmed = trimmed.substring(0, trimmed.length() - 1);
        }
        return trimmed;
    }

    private boolean hasValidImageMagicBytes(byte[] header, int len, String ext) {
        if (len < 4) return false;
        return switch (ext) {
            case "png" -> len >= 8
                    && (header[0] & 0xFF) == 0x89
                    && header[1] == 0x50
                    && header[2] == 0x4E
                    && header[3] == 0x47;
            case "jpg" -> (header[0] & 0xFF) == 0xFF
                    && (header[1] & 0xFF) == 0xD8
                    && (header[2] & 0xFF) == 0xFF;
            case "webp" -> len >= 12
                    && header[0] == 'R' && header[1] == 'I' && header[2] == 'F' && header[3] == 'F'
                    && header[8] == 'W' && header[9] == 'E' && header[10] == 'B' && header[11] == 'P';
            default -> false;
        };
    }

    private static StorageTransport defaultTransport() {
        HttpClient client = HttpClient.newBuilder()
                .connectTimeout(Duration.ofSeconds(10))
                .build();
        return new StorageTransport() {
            @Override
            public int upload(String url, String key, String contentType, byte[] bytes)
                    throws IOException, InterruptedException {
                HttpRequest request = HttpRequest.newBuilder()
                        .uri(URI.create(url))
                        .timeout(Duration.ofSeconds(20))
                        .header("Authorization", "Bearer " + key)
                        .header("apikey", key)
                        .header("Content-Type", contentType)
                        .header("x-upsert", "false")
                        .POST(HttpRequest.BodyPublishers.ofByteArray(bytes))
                        .build();
                return client.send(request, HttpResponse.BodyHandlers.discarding()).statusCode();
            }

            @Override
            public int delete(String url, String key) throws IOException, InterruptedException {
                HttpRequest request = HttpRequest.newBuilder()
                        .uri(URI.create(url))
                        .timeout(Duration.ofSeconds(15))
                        .header("Authorization", "Bearer " + key)
                        .header("apikey", key)
                        .DELETE()
                        .build();
                return client.send(request, HttpResponse.BodyHandlers.discarding()).statusCode();
            }
        };
    }
}
