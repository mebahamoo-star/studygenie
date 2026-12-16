package com.studygenie.backend;

import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.boot.ApplicationRunner;
import org.springframework.boot.SpringApplication;
import org.springframework.boot.autoconfigure.SpringBootApplication;
import org.springframework.boot.context.properties.ConfigurationPropertiesScan;
import org.springframework.context.annotation.Bean;
import org.springframework.scheduling.annotation.EnableScheduling;

import javax.sql.DataSource;
import java.io.BufferedReader;
import java.io.File;
import java.io.FileReader;
import java.net.URI;
import java.sql.Connection;

@SpringBootApplication
@ConfigurationPropertiesScan
@EnableScheduling
public class BackendApplication {

	private static final Logger log = LoggerFactory.getLogger(BackendApplication.class);

	public static void main(String[] args) {
		loadDotenv();
		SpringApplication.run(BackendApplication.class, args);
	}

	@Bean
	public ApplicationRunner logActiveDataSourceUrl(DataSource dataSource) {
		return args -> {
			try (Connection conn = dataSource.getConnection()) {
				String rawUrl = conn.getMetaData().getURL();
				log.info("Active DataSource URL: {}", sanitizeJdbcUrl(rawUrl));
			} catch (Exception e) {
				log.warn("Could not inspect active DataSource URL: {}", e.getMessage());
			}
		};
	}

	static String sanitizeJdbcUrl(String rawUrl) {
		if (rawUrl == null || rawUrl.isBlank()) return "<unknown>";
		String sanitized = rawUrl.replaceAll("(?i)://[^/@]+@", "://");
		sanitized = sanitized.replaceAll("(?i)([?&](?:password|pwd|user)=)[^&]*", "$1***");
		return sanitized;
	}

	private static void loadDotenv() {
		// Search for .env in current directory and up to 3 parent levels
		File current = new File(".").getAbsoluteFile();
		File envFile = null;
		for (int i = 0; i < 4; i++) {
			File candidate = new File(current, ".env");
			if (candidate.exists() && candidate.isFile()) {
				envFile = candidate;
				break;
			}
			current = current.getParentFile();
			if (current == null) break;
		}

		if (envFile != null) {
			log.info("Loading environment variables from: {}", envFile.getAbsolutePath());
			try (BufferedReader reader = new BufferedReader(new FileReader(envFile))) {
				String line;
				while ((line = reader.readLine()) != null) {
					line = line.trim();
					if (line.isEmpty() || line.startsWith("#")) continue;
					int eqIdx = line.indexOf('=');
					if (eqIdx > 0) {
						String key = line.substring(0, eqIdx).trim();
						String value = line.substring(eqIdx + 1).trim();
						if ((value.startsWith("\"") && value.endsWith("\"")) ||
							(value.startsWith("'") && value.endsWith("'"))) {
							value = value.substring(1, value.length() - 1);
						}
						// Ignore any deprecated Neon or Singapore database credentials in local .env
						if (value.contains("neon.tech") || value.contains("neondb_owner") || value.startsWith("npg_")
								|| value.contains("oqaosjfdfohopghwqopo") || value.contains("aws-0-ap-southeast-1")) {
							continue;
						}
						if (System.getProperty(key) == null && System.getenv(key) == null) {
							System.setProperty(key, value);
						}
					}
				}
			} catch (Exception e) {
				log.warn("Could not read .env file: {}", e.getMessage());
			}
		}

		// Normalize Neon / PostgreSQL DATABASE_URL to JDBC format if present
		String dbUrl = System.getProperty("DATABASE_URL_UNPOOLED");
		if (dbUrl == null || dbUrl.isBlank()) {
			dbUrl = System.getenv("DATABASE_URL_UNPOOLED");
		}
		if (dbUrl == null || dbUrl.isBlank()) {
			dbUrl = System.getProperty("DATABASE_URL");
		}
		if (dbUrl == null || dbUrl.isBlank()) {
			dbUrl = System.getenv("DATABASE_URL");
		}

		if (dbUrl != null) {
			dbUrl = dbUrl.trim();
			if ((dbUrl.startsWith("\"") && dbUrl.endsWith("\"")) || (dbUrl.startsWith("'") && dbUrl.endsWith("'"))) {
				dbUrl = dbUrl.substring(1, dbUrl.length() - 1).trim();
			}
			// Ignore deprecated Neon or Singapore URLs in local .env so only the Swiss (eu-central-2) database is used
			if (dbUrl.contains("neon.tech") || dbUrl.contains("oqaosjfdfohopghwqopo") || dbUrl.contains("aws-0-ap-southeast-1")) {
				log.info("Ignoring deprecated DATABASE_URL in .env; enforcing Swiss (eu-central-2) Supabase datasource");
				dbUrl = null;
			}
		}

		if (dbUrl != null && (dbUrl.startsWith("postgres://") || dbUrl.startsWith("postgresql://"))) {
			try {
				URI uri = URI.create(dbUrl.replaceFirst("^postgres(ql)?://", "http://"));
				String userInfo = uri.getUserInfo();
				if (userInfo != null && userInfo.contains(":")) {
					String[] parts = userInfo.split(":", 2);
					if (System.getProperty("spring.datasource.username") == null && System.getenv("SPRING_DATASOURCE_USERNAME") == null) {
						System.setProperty("spring.datasource.username", parts[0]);
					}
					if (System.getProperty("spring.datasource.password") == null && System.getenv("SPRING_DATASOURCE_PASSWORD") == null) {
						String pass = parts[1];
						try {
							pass = java.net.URLDecoder.decode(pass, java.nio.charset.StandardCharsets.UTF_8.name());
						} catch (Exception ignored) {}
						System.setProperty("spring.datasource.password", pass);
					}
				}
				String host = uri.getHost();
				int port = uri.getPort() > 0 ? uri.getPort() : 5432;
				String path = uri.getPath();
				String dbName = (path != null && path.startsWith("/")) ? path.substring(1) : (path != null ? path : "neondb");
				String jdbcUrl = "jdbc:postgresql://" + host + ":" + port + "/" + dbName + "?sslmode=require";

				if (System.getProperty("spring.datasource.url") == null && System.getenv("SPRING_DATASOURCE_URL") == null) {
					System.setProperty("spring.datasource.url", jdbcUrl);
				}
				System.setProperty("spring.datasource.driver-class-name", "org.postgresql.Driver");
				System.setProperty("spring.jpa.properties.hibernate.dialect", "org.hibernate.dialect.PostgreSQLDialect");
				log.info("Configured PostgreSQL / Supabase JDBC DataSource from DATABASE_URL: jdbc:postgresql://{}:{}/{}", host, port, dbName);
			} catch (Exception e) {
				log.warn("Failed to parse DATABASE_URL for Neon PostgreSQL: {}", e.getMessage());
			}
		}
	}
}
