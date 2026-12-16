package com.studygenie.backend.config;

import com.studygenie.backend.security.StompAuthChannelInterceptor;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.context.annotation.Configuration;
import org.springframework.messaging.simp.config.ChannelRegistration;
import org.springframework.messaging.simp.config.MessageBrokerRegistry;
import org.springframework.web.socket.config.annotation.EnableWebSocketMessageBroker;
import org.springframework.web.socket.config.annotation.StompEndpointRegistry;
import org.springframework.web.socket.config.annotation.WebSocketMessageBrokerConfigurer;

import java.util.Arrays;

/**
 * WebSocket / STOMP configuration for per-course real-time chat.
 */
@Configuration
@EnableWebSocketMessageBroker
public class WebSocketConfig implements WebSocketMessageBrokerConfigurer {

    private final StompAuthChannelInterceptor stompAuthChannelInterceptor;
    private final String[] allowedOrigins;

    public WebSocketConfig(
            StompAuthChannelInterceptor stompAuthChannelInterceptor,
            @Value("${app.cors.allowed-origins:${cors.allowed-origins:http://localhost:3000,http://localhost:5173}}") String allowedOrigins) {
        this.stompAuthChannelInterceptor = stompAuthChannelInterceptor;
        this.allowedOrigins = Arrays.stream(allowedOrigins.split(","))
                .map(String::trim)
                .filter(s -> !s.isEmpty())
                .toArray(String[]::new);
    }

    @Override
    public void configureMessageBroker(MessageBrokerRegistry registry) {
        registry.enableSimpleBroker("/topic", "/queue");
        registry.setApplicationDestinationPrefixes("/app");
        registry.setUserDestinationPrefix("/user");
    }

    @Override
    public void registerStompEndpoints(StompEndpointRegistry registry) {
        java.util.List<String> patterns = new java.util.ArrayList<>(Arrays.asList(allowedOrigins));
        patterns.addAll(Arrays.asList(
                "http://localhost*",
                "https://localhost*",
                "capacitor://*",
                "ionic://*",
                "http://10.0.2.2*",
                "http://127.0.0.1*",
                "https://127.0.0.1*",
                "http://192.168.*",
                "https://192.168.*",
                "http://10.*",
                "https://10.*",
                "http://172.*",
                "https://172.*",
                "http://100.*",
                "https://100.*",
                "http://*.local*",
                "https://*.local*"
        ));
        registry.addEndpoint("/ws")
                .setAllowedOriginPatterns(patterns.toArray(String[]::new));
    }

    @Override
    public void configureClientInboundChannel(ChannelRegistration registration) {
        registration.interceptors(stompAuthChannelInterceptor);
    }
}
