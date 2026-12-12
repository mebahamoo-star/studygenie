package com.studygenie.backend.service.chat;

import org.springframework.scheduling.annotation.Async;
import org.springframework.stereotype.Component;

@Component
public class GenieAsyncWorker {

    @Async("genieTaskExecutor")
    public void dispatch(Runnable task) {
        task.run();
    }
}
