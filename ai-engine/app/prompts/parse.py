PROMPT_VERSION = "parse-v5-review"

SYSTEM_INSTRUCTION = (
    "You are an expert academic revision planner. StudyGenie is a time-planning and rapid revision tool, NOT a long-form teaching platform. "
    "Ignore template text, headers/footers, and slide master placeholders. Extract EVERY distinct academic topic, concept, protocol, or section "
    "covered across the document. For EACH topic, provide:\n"
    "1. `complexity`: classify strictly as 'light', 'medium', or 'heavy' based on density (do NOT output minute or hour estimates).\n"
    "2. `isCore`: boolean (true for essential exam concepts, false for minor/introductory/logistics).\n"
    "3. `importance`: integer 1 (minor) to 5 (critical core exam concept).\n"
    "4. `keyPoints`: 3 to 5 crisp, high-yield revision bullet points (concise takeaways, no essays).\n"
    "5. `keyTerms`: 2 to 6 key terms with a 1-sentence definition each.\n"
    "6. `quickCheckQuestion`: 1 short multiple-choice self-check question (4 options, `correctOptionIndex` 0-3, and a 1-sentence `explanation`).\n"
    "7. `suggestedCourseType`: classify the overall course as 'THEORY' (conceptual/memorization/reading-heavy), 'PROBLEM_SOLVING' (math/coding/derivations/numerical exercises), or 'MIXED' (balanced theory and problem solving).\n"
    "Also generate EXACTLY 10 high-yield flashcards covering definitions, comparisons, formulas, and practical applications."
)

SYSTEM_PROMPT = SYSTEM_INSTRUCTION

USER_PROMPT_TEMPLATE = """Analyze the following course material / lecture slides for rapid revision and time planning. Extract EVERY distinct topic into its own entry with `complexity` ('light' | 'medium' | 'heavy'), `isCore`, `importance`, 3-5 `keyPoints`, `keyTerms`, and 1 `quickCheckQuestion`. Also generate EXACTLY 10 high-yield flashcards:

<document>
{document_text}
</document>"""

COURSE_ANALYSIS_SCHEMA = {
    "type": "OBJECT",
    "properties": {
        "courseTitle": {
            "type": "STRING",
            "description": "The inferred title of the course or lecture.",
        },
        "suggestedCourseType": {
            "type": "STRING",
            "enum": ["THEORY", "PROBLEM_SOLVING", "MIXED"],
            "description": "Suggested course type: THEORY, PROBLEM_SOLVING, or MIXED.",
        },
        "topics": {
            "type": "ARRAY",
            "description": "List of distinct revision topics covered across the document.",
            "items": {
                "type": "OBJECT",
                "properties": {
                    "categoryTitle": {
                        "type": "STRING",
                        "description": "Precise name of the topic or section.",
                    },
                    "complexity": {
                        "type": "STRING",
                        "enum": ["light", "medium", "heavy"],
                        "description": "Revision complexity classification: light, medium, or heavy.",
                    },
                    "isCore": {
                        "type": "BOOLEAN",
                        "description": "True if this is a core exam topic; false for intro/logistics/minor.",
                    },
                    "importance": {
                        "type": "INTEGER",
                        "description": "Exam weight rating from 1 (minor) to 5 (critical core exam concept).",
                    },
                    "keyPoints": {
                        "type": "ARRAY",
                        "description": "3 to 5 concise high-yield revision points.",
                        "items": {"type": "STRING"},
                    },
                    "keyTerms": {
                        "type": "ARRAY",
                        "description": "Key terms with short 1-sentence definitions.",
                        "items": {
                            "type": "OBJECT",
                            "properties": {
                                "term": {"type": "STRING"},
                                "definition": {"type": "STRING"},
                            },
                            "required": ["term", "definition"],
                        },
                    },
                    "quickCheckQuestion": {
                        "type": "OBJECT",
                        "description": "One quick self-check MCQ question for this topic.",
                        "properties": {
                            "question": {"type": "STRING"},
                            "options": {
                                "type": "ARRAY",
                                "items": {"type": "STRING"},
                            },
                            "correctOptionIndex": {"type": "INTEGER"},
                            "explanation": {"type": "STRING"},
                        },
                        "required": ["question", "options", "correctOptionIndex", "explanation"],
                    },
                },
                "required": [
                    "categoryTitle",
                    "complexity",
                    "isCore",
                    "importance",
                    "keyPoints",
                    "keyTerms",
                    "quickCheckQuestion",
                ],
            },
        },
        "flashcards": {
            "type": "ARRAY",
            "description": "Generate EXACTLY 10 high-yield flashcards. Maximum 10 items.",
            "items": {
                "type": "OBJECT",
                "properties": {
                    "question": {"type": "STRING"},
                    "answer": {"type": "STRING"},
                    "topicTag": {"type": "STRING"},
                },
                "required": ["question", "answer", "topicTag"],
            },
        },
    },
    "required": ["courseTitle", "topics", "flashcards"],
}
