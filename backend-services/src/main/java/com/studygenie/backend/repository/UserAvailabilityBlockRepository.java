package com.studygenie.backend.repository;

import com.studygenie.backend.entity.UserAvailabilityBlock;
import org.springframework.data.jpa.repository.JpaRepository;
import org.springframework.stereotype.Repository;

import java.util.List;

@Repository
public interface UserAvailabilityBlockRepository extends JpaRepository<UserAvailabilityBlock, Long> {
    List<UserAvailabilityBlock> findByStudentIdOrderByDayOfWeekAscStartTimeAsc(Long studentId);

    void deleteByStudentId(Long studentId);
}
