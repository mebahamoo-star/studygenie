# Known Pre-Existing Test Failures

These failures were confirmed on baseline commit `dc03c46` (before Step 1 retry/overload changes) and are intentionally deferred out of Step 1.

## `ai-engine` (`pytest`) — 7 failures (baseline: 65 passed, 7 failed)

1. `tests/test_parse.py::test_parse_syllabus_text_fake_provider`
   - Asserts `estimated_hours == 2.0`, receives `0.17`.
2. `tests/test_planner.py::test_planner_exam_date_equal_start_date_rejected`
   - Expects `AppError` when `exam_date == start_date`, but same-day exams are now allowed.
3. `tests/test_planner.py::test_planner_adapts_to_heavily_tested_topics`
   - `IndexError: list index out of range` on `res.tasks[0]`.
4. `tests/test_planner.py::test_planner_adapts_to_hard_topics_and_course_difficulty`
   - Asserts `study_mins >= 150`, receives `10`.
5. `tests/test_planner.py::test_planner_12_topics_24_days_balanced_and_cumulative_review`
   - Final study day contains non-`REVIEW` task(s).
6. `tests/test_planner.py::test_planner_20_topics_14_days_last_3_importance_5_prioritized[NORMAL-1-rest_days0-0.2]`
   - Asserts `len(res.skipped_topics) > 0`, receives `0`.
7. `tests/test_planner.py::test_planner_exam_tomorrow`
   - Asserts `t1` is in `res.skipped_topics`, returns `False`.

## `backend-services` (`mvnw test`) — 7 pre-existing failures (baseline: 269 run, 8 failures, 0 errors, 3 skipped)

1. `BrowseAndJoinIntegrationTest.testGetCourseTopics_NoSyllabus`
   - Expected `404`, got `403`.
2. `BrowseAndJoinIntegrationTest.testGetCourseTopics_Ready`
   - Expected `200`, got `403`.
3. `BrowseAndJoinIntegrationTest.testJoinCourse_AlreadyJoined_Returns409`
   - Expected message `You have already joined this course and generated a plan.`, got `You already have a study plan for this exam.`.
4. `BrowseAndJoinIntegrationTest.testJoinCourse_PastOrTodayExamDate_Returns400`
   - Expected `400`, got `200`.
5. `AdminControllerSecurityIntegrationTest.registrationCannotSetOrEscalateRoleFromRequestBody`
   - Expected `201`, got `400`.
6. `AdminControllerSecurityIntegrationTest.suspendedUserCannotLoginOrRefreshTokensAndExistingTokensAreRejected`
   - Expected `200`, got `403`.
7. `SyllabusFileAccessIntegrationTest.uploadThenOpenReturnsBytesAndEnforcesVisibilityTiersAnd404`
   - Baseline failed at line 177 (`Expected <200> but was <403>`).

*(Note: `CourseDraftWizardIntegrationTest.cancelDraftRemovesDraftAndFilesAndCleanupDeletesOnlyExpiredDrafts` failed on baseline with `500` vs `200` but passes in the current branch.)*
