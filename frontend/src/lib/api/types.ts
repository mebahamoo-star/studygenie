export interface ApiResponse<T = any> {
  success: boolean;
  message?: string;
  data?: T;
  errorCode?: string;
  timestamp?: string;
}

export interface RegisterVerificationResponse {
  verificationRequired: boolean;
  email: string;
  message?: string;
}

export type UserRole = "STUDENT" | "MODERATOR" | "ADMIN";
export type AccountStatus = "ACTIVE" | "SUSPENDED";

export interface UserSummary {
  id: number;
  fullName: string;
  email: string;
  role?: UserRole;
  status?: AccountStatus;
  avatarUrl?: string | null;
  avatarUpdatedAt?: string | null;
  fullNameUpdatedAt?: string | null;
  universityId?: number | null;
  universityName?: string | null;
  college?: string | null;
  timezone?: string | null;
}

export interface AuthResponse {
  accessToken: string;
  refreshToken: string;
  tokenType: string;
  expiresIn: number;
  refreshExpiresIn: number;
  user: UserSummary;
}

export interface University {
  id: number;
  name: string;
  nameAr?: string | null;
  city?: string | null;
  type?: string | null;
}

export interface College {
  id: number;
  name: string;
  nameAr?: string | null;
  universityId: number;
}

export type CourseStatus = "ready" | "none" | "processing";

export type CourseType = "THEORY" | "PROBLEM_SOLVING" | "MIXED";

export interface PracticeFileItem {
  id: number;
  courseId: number;
  title: string;
  fileType: "PROBLEM_SHEET" | "PAST_EXAM" | string;
  fileName: string;
  linkedTopicIds: number[];
  questionCount?: number | null;
  uploadedAt: string;
}

export interface PracticeLogResult {
  task: PlanTask;
  scorePct: number;
  outcome: "EXTRA_PRACTICE_SOON" | "REVIEW_IN_FEW_DAYS" | "MASTERED" | string;
  scheduledFollowUpDate?: string | null;
  xpGranted: boolean;
}

export type CheatSheetType = "FORMULAS" | "COMPARISON" | "TERMS" | "STEPS";
export type CheatSheetSelfRating = "GOT_IT" | "ALMOST" | "MISSED";

export interface CheatSheetRowDto {
  cells: string[];
  sourceTopicId: number;
  sourceTopicTitle?: string | undefined;
}

export interface CheatSheetItem {
  id: number;
  courseId: number;
  chapterId?: string | null | undefined;
  chapterNumber?: number | null | undefined;
  chapterTitle: string;
  contentHash: string;
  tableType: CheatSheetType;
  title: string;
  columns: string[];
  rows: CheatSheetRowDto[];
  sourceTopicIds: number[];
  pinned: boolean;
  selfTestResults?: Record<string, CheatSheetSelfRating> | undefined;
  modelUsed?: string | null | undefined;
  createdAt?: string | undefined;
  updatedAt?: string | undefined;
}

export interface CheatSheetListResponse {
  sheets: CheatSheetItem[];
  suggestedTypes: CheatSheetType[];
  dailyUsed: number;
  dailyLimit: number;
  cached: boolean;
}

export interface Course {
  id: string | number;
  name: string;
  code?: string;
  collegeId?: number;
  status: CourseStatus;
  courseType?: CourseType;
  ownerId?: number | null;
  archivedAt?: string | null;
  deletedAt?: string | null;
  memberCount?: number;
  readOnly?: boolean;
  topics?: Topic[];
}

export interface CourseMemberDto {
  studentId: number;
  fullName: string;
  avatarUrl?: string | null;
  role: "OWNER" | "MEMBER";
  joinedAt?: string | null;
}

export interface Topic {
  id: number;
  name: string;
  weekNumber?: number;
  importance?: number;
  complexity?: "light" | "medium" | "heavy" | string;
  isCore?: boolean;
  customMinutes?: number | null;
  reviewDataJson?: string | null;
  keyPoints?: string[];
  keyTerms?: { term: string; definition: string }[];
  quickCheckQuestion?: {
    question: string;
    options: string[];
    correctOptionIndex: number;
    explanation: string;
  } | null;
  durationMinutes?: number;
  subtopics?: string[] | any[];
  contentExcerpt?: string;
  fileName?: string;
  fileIndex?: number;
  slideCount?: number;
}

export interface PlanTask {
  id?: number;
  date: string;
  topic_ref?: string;
  topicRef?: string;
  topic_title?: string;
  topicTitle?: string;
  task_type?: string;
  taskType?: string;
  minutes: number;
  description?: string;
  subtopics?: string[];
  is_completed?: boolean;
  isCompleted?: boolean;
  completed_at?: string | null;
  completedAt?: string | null;
  xp_awarded?: boolean;
  xpAwarded?: boolean;
  practice_score_pct?: number | null;
  practiceScorePct?: number | null;
  practice_file_id?: number | null;
  practiceFileId?: number | null;
  practice_file_name?: string | null;
  practiceFileName?: string | null;
  question_start?: number | null;
  questionStart?: number | null;
  question_end?: number | null;
  questionEnd?: number | null;
  // UI helper mappings:
  t?: string;
  tag?: string;
  min?: number;
}

export interface PlanSummary {
  mode: string;
  study_days: number;
  capacity_minutes: number;
  planned_minutes: number;
  planned_topics: number;
  skipped_count: number;
  feasible: boolean;
  warnings?: string[];
  archived?: boolean;
  course_type?: CourseType | string;
  courseType?: CourseType | string;
  practice_total_attempts?: number;
  practiceTotalAttempts?: number;
  practice_accuracy_pct?: number | null;
  practiceAccuracyPct?: number | null;
  mastered_topics_count?: number;
  masteredTopicsCount?: number;
}

export type PlanExamType = "FIRST" | "SECOND" | "MID" | "FINAL";

export interface AutoDailyTimeEstimate {
  totalMinutes: number;
  studyDays: number;
  dailyMinutes: number;
  exceedsMax: boolean;
  zeroStudyDays: boolean;
  unfinishedTopicCount: number;
  reviewMinutes?: number;
  reviewShare?: number;
  otherPlansDailyMinutes?: number;
}

export interface PlanResponseData {
  plan_id?: number;
  planId?: number;
  exam_type?: PlanExamType | string;
  examType?: PlanExamType | string;
  selected_topic_ids?: number[];
  selectedTopicIds?: number[];
  tasks: PlanTask[];
  skippedTopics?: any[];
  summary: PlanSummary;
  exam_date?: string;
  examDate?: string;
  daily_hours?: number;
  dailyHours?: number;
  rest_weekdays?: number[];
  restWeekdays?: number[];
  weekday_hours?: Record<string, number> | Record<number, number> | null;
  weekdayHours?: Record<string, number> | Record<number, number> | null;
}

export interface Flashcard {
  cardId: string;
  front: string;
  back: string;
}

export type Sm2Rating = "AGAIN" | "HARD" | "GOOD" | "EASY";

export interface ReviewItem {
  cardId: string;
  rating: Sm2Rating;
}

export interface ReviewResponse {
  reviewed: number;
  counted: number;
  againCount: number;
  hardCount: number;
  goodCount: number;
  easyCount: number;
  xpEarned?: number;
  dailyFlashcardXp?: number;
  dailyFlashcardXpLimit?: number;
  dailyLimitReached?: boolean;
  newlyUnlockedBadges?: BadgeItem[];
}

export interface ProgressResponse {
  totalCards: number;
  newCards: number;
  learningCards: number;
  matureCards: number;
  dueToday: number;
  averageEaseFactor?: number;
  nextDueDate?: string | null;
}

export interface ClientQuizQuestion {
  questionId: string;
  type?: "MCQ" | "TRUE_FALSE" | "SHORT_ANSWER" | string;
  question: string;
  options: string[];
  topicRef?: string;
  chapterTitle?: string;
}

export interface QuizQuestionResult {
  questionId: string;
  correct: boolean;
  correctOptionIndex?: number | null;
  correctAnswerText?: string | null;
  explanation: string;
}

export interface QuizSubmissionResponse {
  score: number;
  total: number;
  percentage: number;
  passed: boolean;
  xpEligible: boolean;
  results: QuizQuestionResult[];
}

<<<<<<< HEAD
export interface BadgeItem {
  id: string;
  name: string;
  description: string;
  unlockedAt?: string;
  category?: string;
  level?: number;
  tier?: string;
}

export type Badge = BadgeItem;

export interface BadgeLevelItem {
  badgeId: string;
  level: number;
  tier: string;
  name: string;
  description: string;
  threshold: number;
  unlocked: boolean;
  unlockedAt?: string | null;
}

export interface BadgeCategoryProgress {
  category: string;
  title: string;
  unit: string;
  currentValue: number;
  currentLevel: number;
  currentTier: string;
  nextTarget?: number | null;
  nextLevel?: number | null;
  nextTier?: string | null;
  levels: BadgeLevelItem[];
}

export type StreakState = "NORMAL" | "HOURGLASS" | "LOST" | "NONE";

export interface GamificationProfile {
  userId: number;
  displayName: string;
  currentXp: number;
  currentLevel: number;
  currentStreakDays: number;
  longestStreakDays: number;
  lastStudyDate?: string | null;
  studiedToday?: boolean;
  streakAtRisk?: boolean;
  streakState?: StreakState;
  expiresAt?: string | null;
  unlockedBadges: BadgeItem[];
  badgeProgress?: BadgeCategoryProgress[];
}

export interface LeaderboardEntry {
  userId?: number | null;
  displayName: string;
  xp: number;
  level: number;
  avatarUrl?: string | null;
  universityName?: string | null;
  college?: string | null;
  uni?: string;
  me?: boolean;
}

export interface PublicUserProfile {
  id: number;
  displayName: string;
  avatarUrl?: string | null;
  universityName?: string | null;
  college?: string | null;
  level: number;
  totalXp: number;
  leaderboardRank: number;
  dayStreak: number;
  badgeCount: number;
  badges: Badge[];
}

export interface CourseReport {
  id?: number;
  courseId?: number | string;
  courseName: string;
  reason: string;
  details?: string;
  reportedBy?: string;
  status?: string;
  createdAt?: string;
}

export interface AdminPageResponse<T> {
  items: T[];
  page: number;
  size: number;
  totalElements: number;
  totalPages: number;
}

export interface DailyMetricPoint {
  date: string;
  count: number;
}

export interface AdminOverviewDto {
  totalUsers: number;
  activeUsersToday: number;
  activeUsers7d: number;
  newSignupsToday: number;
  newSignups7d: number;
  totalCourses: number;
  enrolledCount: number;
  uploadsToday: number;
  openReports: number;
  openChatReports?: number;
  openGenieReports?: number;
  failedAnalyses: number;
  dailySignups: DailyMetricPoint[];
  dailyActivity: DailyMetricPoint[];
}

export interface AdminReportDto {
  id: number;
  courseId?: number | null;
  courseCode?: string | null;
  courseName: string;
  universityName?: string | null;
  studentId?: number | null;
  studentName?: string | null;
  studentEmail?: string | null;
  reportedBy?: string | null;
  reason: string;
  details?: string | null;
  description?: string | null;
  status: "PENDING" | "IN_REVIEW" | "RESOLVED" | "REJECTED" | string;
  adminNote?: string | null;
  resolvedById?: number | null;
  resolvedBy?: string | null;
  resolvedByName?: string | null;
  resolvedByEmail?: string | null;
  resolvedAt?: string | null;
  updatedAt?: string | null;
  createdAt?: string | null;
}

export interface AdminReportCountsDto {
  openCourseReports: number;
  openChatReports: number;
  openGenieReports: number;
}

export interface AdminChatReportDto {
  id: number;
  reportType: "CHAT" | "GENIE" | string;
  messageId: number;
  courseId?: number | null;
  courseName?: string | null;
  reporterId?: number | null;
  reporterName?: string | null;
  reporterEmail?: string | null;
  reason: string;
  details?: string | null;
  status: "PENDING" | "IN_REVIEW" | "RESOLVED" | "REJECTED" | string;
  adminNote?: string | null;
  resolvedById?: number | null;
  resolvedBy?: string | null;
  resolvedAt?: string | null;
  updatedAt?: string | null;
  createdAt?: string | null;
  messageContentSnapshot?: string | null;
  messageAuthorId?: number | null;
  messageAuthorName?: string | null;
  messageCreatedAt?: string | null;
  messageDeleted: boolean;
  authorMuted: boolean;
  reportCount: number;
  reasons?: string[];
}

export interface AdminTopicDto {
  id: number;
  chapterTitle?: string;
  title?: string;
  name?: string;
  orderIndex?: number;
  weekNumber?: number;
  estimatedHours?: number;
  contentExcerpt?: string | null;
}

export interface AdminCourseDto {
  id: number;
  name: string;
  collegeId?: number | null;
  collegeName?: string | null;
  universityId?: number | null;
  universityName?: string | null;
  status: "READY" | "NO_SYLLABUS" | "ANALYZING" | "FAILED" | string;
  verified: boolean;
  locked: boolean;
  deletedAt?: string | null;
  enrollmentCount: number;
  topicCount: number;
  openReportCount: number;
  openChatReportCount?: number;
  openGenieReportCount?: number;
  createdAt?: string | null;
  topics?: AdminTopicDto[];
}

export interface AdminUniversityDto {
  id: number;
  name: string;
  city?: string | null;
  collegeCount: number;
  courseCount: number;
}

export interface AdminCollegeDto {
  id: number;
  name: string;
  universityId?: number | null;
  universityName?: string | null;
  courseCount: number;
}

export interface AdminUserDto {
  id: number;
  fullName: string;
  email: string;
  role: UserRole;
  status: AccountStatus;
  universityId?: number | null;
  universityName?: string | null;
  authProvider: string;
  enrolledCoursesCount: number;
  geniePoints: number;
  streakCount: number;
  longestStreakDays: number;
  lastStudyDate?: string | null;
  lastActiveAt?: string | null;
  createdAt?: string | null;
  avatarUrl?: string | null;
}

export interface AdminAuditLogDto {
  id: number;
  adminId: number;
  adminEmail: string;
  action: string;
  targetType: string;
  targetId?: string | null;
  beforeSummary?: string | null;
  afterSummary?: string | null;
  ip?: string | null;
  userAgent?: string | null;
  createdAt: string;
}

export type ChatMessageType = "GENERAL" | "QUESTION" | "BOT";

export interface GenieCitationDto {
  topicId: number;
  chapterNumber: number;
  label: string;
}

export interface GenieQuotaDto {
  dailyUsed: number;
  dailyLimit: number;
  remainingToday: number;
}

export interface ChatMessageDto {
  id: number;
  courseId: number;
  senderId?: number | null;
  senderName: string;
  senderAvatarUrl?: string | null;
  isCourseOwner: boolean;
  content: string;
  parentId?: number | null;
  topicId?: number | null;
  topicTitle?: string | null;
  type: ChatMessageType;
  isAnswer: boolean;
  pinned: boolean;
  replyCount: number;
  createdAt: string;
  botStatus?: "THINKING" | "ANSWERED" | "LIMIT_REACHED" | "ERROR" | null;
  citations?: GenieCitationDto[];
  cachedFromAt?: string | null;
  triggerMessageId?: number | null;
  thumbsUpCount?: number;
  thumbsDownCount?: number;
  myFeedback?: boolean | null;
}

export interface ChatPageDto {
  messages: ChatMessageDto[];
  page: number;
  size: number;
  totalElements: number;
  totalPages: number;
  hasNext: boolean;
  canModerate: boolean;
  isMuted: boolean;
  mutedUntil?: string | null;
  genieDailyLimit?: number;
  genieRemainingToday?: number;
}

export interface ChatThreadDto {
  question: ChatMessageDto;
  replies: ChatMessageDto[];
}

export interface TopHelperDto {
  studentId: number;
  displayName: string;
  avatarUrl?: string | null;
  acceptedAnswers: number;
}

export interface ChatMuteDto {
  id: number;
  courseId: number;
  studentId: number;
  studentName: string;
  mutedByName: string;
  reason?: string | null;
  mutedUntil?: string | null;
  createdAt: string;
}

export interface ChatUnreadDto {
  courseId: number;
  unreadCount: number;
}

export interface ChatEventDto {
  eventType:
    | "MESSAGE_CREATED"
    | "MESSAGE_UPDATED"
    | "MESSAGE_DELETED"
    | "MESSAGE_PINNED"
    | "ANSWER_MARKED"
    | "USER_MUTED"
    | "USER_UNMUTED";
  message?: ChatMessageDto | null;
  messageId?: number | null;
  parentId?: number | null;
  targetStudentId?: number | null;
  pinned?: boolean | null;
  isAnswer?: boolean | null;
}
