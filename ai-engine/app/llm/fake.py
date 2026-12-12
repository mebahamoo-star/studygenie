import asyncio

from pydantic import BaseModel

from app.llm.base import LLMInvalidOutput, Provider, ProviderRateLimited, ProviderTimeout


class FakeProvider(Provider):
    async def _execute(self, user: str, model: str, schema: type[BaseModel]) -> tuple[BaseModel, dict[str, int], str]:
        # Forced errors
        if "FORCE_ERROR: timeout" in user:
            raise ProviderTimeout("Forced timeout")
        if "FORCE_ERROR: rate_limit" in user:
            raise ProviderRateLimited("Forced rate limit")
        if "FORCE_ERROR: invalid" in user:
            raise LLMInvalidOutput("Forced invalid output")
            
        await asyncio.sleep(0.01) # Simulate some delay
        
        # We need to construct a valid instance of `schema`.
        # For simplicity, we just use some hardcoded dummy values matching the expected schemas.
        # It's better to detect the schema type based on its name.
        schema_name = schema.__name__
        
        if schema_name in ("CourseAnalysisResult", "ParseResult"):
            topics = []
            if "FORCE_ERROR: zero_topics" not in user:
                topics = [
                    {
                        "categoryTitle": "Introduction to AI derived from input",
                        "chapter_title": "Introduction to AI derived from input",
                        "order_index": 1,
                        "estimated_hours": 2.0,
                        "importance": 3,
                        "subtopics": [
                            {"title": "Basics", "summary": "Fundamental concepts and definitions."},
                            {"title": "History", "summary": "Evolution and key milestones in AI."}
                        ]
                    },
                    {
                        "categoryTitle": "Advanced Topics",
                        "chapter_title": "Advanced Topics",
                        "order_index": 2,
                        "estimated_hours": 4.5,
                        "importance": 5,
                        "subtopics": [
                            {"title": "Deep Learning", "summary": "Neural networks and gradient descent."},
                            {"title": "Transformers", "summary": "Self-attention and sequence modeling."}
                        ]
                    }
                ]
            data = {
                "course_title": "Fake Course",
                "courseTitle": "Fake Course",
                "language": "en",
                "topics": topics,
                "flashcards": [
                    {
                        "question": "What is AI?",
                        "answer": "Artificial Intelligence",
                        "topicTag": "Introduction to AI derived from input"
                    }
                ]
            }
        elif schema_name == "StudyKitResult":
            if "matching the language of the chapter content above (`ar`)" in user or "in the same language as the chapter content above (`ar`)" in user:
                data = {
                    "flashcards": [
                        {"front": "ما هو الذكاء الاصطناعي؟", "back": "قدرة الأنظمة الحاسوبية على محاكاة الذكاء البشري."}
                    ],
                    "quiz": [
                        {
                            "type": "MCQ",
                            "question": "أي مما يلي يُعد فرعاً من فروع الذكاء الاصطناعي؟",
                            "options": ["التعلم الآلي", "الطبخ", "السباحة", "الرسم"],
                            "correct_option_index": 0,
                            "explanation": "التعلم الآلي فرع أساسي من الذكاء الاصطناعي."
                        },
                        {
                            "type": "TRUE_FALSE",
                            "question": "تستخدم الشبكات العصبية طبقات مترابطة لمعالجة البيانات.",
                            "options": ["True", "False"],
                            "correct_option_index": 0,
                            "correct_answer_text": "True",
                            "explanation": "الشبكات العصبية تتكون من عقد وطبقات مترابطة."
                        },
                        {
                            "type": "SHORT_ANSWER",
                            "question": "ما الاسم العربي لاختصار NLP؟",
                            "options": ["معالجة اللغات الطبيعية"],
                            "correct_option_index": 0,
                            "correct_answer_text": "معالجة اللغات الطبيعية",
                            "explanation": "NLP تعني معالجة اللغات الطبيعية."
                        }
                    ]
                }
            else:
                data = {
                    "flashcards": [
                        {"front": "What is AI?", "back": "Artificial Intelligence"}
                    ],
                    "quiz": [
                        {
                            "type": "MCQ",
                            "question": "Which is an AI subfield?",
                            "options": ["Machine Learning", "Cooking", "Driving"],
                            "correct_option_index": 0,
                            "explanation": "ML is a subfield of AI."
                        },
                        {
                            "type": "TRUE_FALSE",
                            "question": "AI stands for Artificial Intelligence.",
                            "options": ["True", "False"],
                            "correct_option_index": 0,
                            "correct_answer_text": "True",
                            "explanation": "Standard acronym."
                        },
                        {
                            "type": "SHORT_ANSWER",
                            "question": "What does the letter P stand for in NLP?",
                            "options": ["Processing"],
                            "correct_option_index": 0,
                            "correct_answer_text": "Processing",
                            "explanation": "NLP stands for Natural Language Processing."
                        }
                    ]
                }
        elif schema_name == "CheatSheetLLMResult":
            import re

            ids = re.findall(r"\[ID=([^\]]+)\]", user)
            first_id = ids[0] if ids else "1"
            req_match = re.search(r"REQUESTED_TYPES:\s*([^\n]+)", user)
            raw_types = req_match.group(1).split(",") if req_match else ["TERMS"]
            tables = []
            for rtype in [t.strip().upper() for t in raw_types if t.strip()]:
                if rtype == "FORMULAS":
                    tables.append(
                        {
                            "type": "FORMULAS",
                            "title": "Key Formulas",
                            "columns": ["Formula", "When to Use", "Example", "Common Mistake"],
                            "rows": [
                                {
                                    "cells": ["$F = ma$", "Relating net force, mass, and acceleration", "$F = 2 \\cdot 5 = 10\\text{ N}$", "Forgetting to sum all forces first"],
                                    "source_topic_id": first_id,
                                }
                            ],
                            "source_topic_ids": [first_id],
                        }
                    )
                elif rtype == "COMPARISON":
                    tables.append(
                        {
                            "type": "COMPARISON",
                            "title": "Concept Comparison",
                            "columns": ["Concept", "Core Idea", "Trade-off"],
                            "rows": [
                                {
                                    "cells": ["Concept A", "Stored chapter summary point A", "Fast lookup"],
                                    "source_topic_id": first_id,
                                }
                            ],
                            "source_topic_ids": [first_id],
                        }
                    )
                elif rtype == "STEPS":
                    tables.append(
                        {
                            "type": "STEPS",
                            "title": "Solution Steps",
                            "columns": ["Step", "Action", "Check"],
                            "rows": [
                                {
                                    "cells": ["1", "Identify known values from stored topic", "Units match"],
                                    "source_topic_id": first_id,
                                }
                            ],
                            "source_topic_ids": [first_id],
                        }
                    )
                else:
                    tables.append(
                        {
                            "type": "TERMS",
                            "title": "Key Terms",
                            "columns": ["Term", "Definition", "Context"],
                            "rows": [
                                {
                                    "cells": ["Key Term", "Definition from stored topic", "Chapter review"],
                                    "source_topic_id": first_id,
                                }
                            ],
                            "source_topic_ids": [first_id],
                        }
                    )
            data = {"tables": tables}
        elif schema_name == "GenieTopicSelectionResult":
            import re as _re

            outline_match = _re.search(r"<course_outline>\s*([\s\S]*?)\s*</course_outline>", user)
            q_match = _re.search(r"<student_question>\s*([\s\S]*?)\s*</student_question>", user)
            outline_text = outline_match.group(1) if outline_match else ""
            q_text = q_match.group(1) if q_match else user
            q_tokens = {
                w.lower()
                for w in _re.findall(r"[\w\u0600-\u06FF]{3,}", q_text)
                if w.lower() not in {"what", "how", "why", "the", "and", "for", "with", "this", "that", "explain", "genie", "graded", "exam", "homework", "assignment", "solve", "using"}
            }
            selected_ids: list[str] = []
            for line in outline_text.splitlines():
                m = _re.match(r"\[TOPIC_ID=([^\]]+)\]\s*(.+)", line.strip())
                if not m:
                    continue
                tid, title = m.group(1).strip(), m.group(2).lower()
                if any(tok in title for tok in q_tokens):
                    selected_ids.append(tid)
                if len(selected_ids) >= 3:
                    break
            data = {"topic_ids": selected_ids}
        elif schema_name == "GenieLLMResult":
            import re as _re

            mat_match = _re.search(r"<course_material>\s*([\s\S]*?)\s*</course_material>", user)
            q_match = _re.search(r"<student_question>\s*([\s\S]*?)\s*</student_question>", user)
            mat_text = mat_match.group(1) if mat_match else ""
            q_text = q_match.group(1) if q_match else user
            has_arabic = bool(_re.search(r"[\u0600-\u06FF]", q_text))

            topic_matches = _re.findall(r"\[TOPIC_ID=([^\]]+)\][^\n]*", mat_text)
            q_tokens = {
                w.lower()
                for w in _re.findall(r"[\w\u0600-\u06FF]{3,}", q_text)
                if w.lower() not in {"what", "how", "why", "the", "and", "for", "with", "this", "that", "explain", "genie", "graded", "exam", "homework", "assignment", "solve"}
            }
            mat_lower = mat_text.lower()
            matched_tokens = [w for w in q_tokens if w in mat_lower]

            if not matched_tokens:
                ans = (
                    "هذا السؤال غير مغطى في فصول أو ملفات هذه المادة المسجلة. يُفضل طرحه كسؤال عادي في Q&A."
                    if has_arabic
                    else "This isn't found in the course material. Try posting it in Q&A."
                )
                data = {
                    "in_material": False,
                    "language": "ar" if has_arabic else "en",
                    "answer": ans,
                    "source_topic_ids": [],
                }
            elif any(k in q_text.lower() for k in ("graded", "assignment", "homework", "واجب", "امتحان")):
                first_tid = topic_matches[0] if topic_matches else ""
                ans = (
                    "توجيه لحل الواجب: راجع القوانين والخطوات في المادة وابدأ بتحديد المعطيات والمجهول دون إعطائك الحل النهائي."
                    if has_arabic
                    else "Hint for your graded problem: identify the given quantities, apply the method from the chapter, and solve step by step (final answer withheld)."
                )
                data = {
                    "in_material": True,
                    "language": "ar" if has_arabic else "en",
                    "answer": ans,
                    "source_topic_ids": [first_tid] if first_tid else [],
                }
            else:
                first_tid = topic_matches[0] if topic_matches else ""
                snippet_lines = [ln.strip() for ln in mat_text.splitlines() if ln.strip() and not ln.startswith("[")][:2]
                summary = " ".join(snippet_lines)[:260] or "Based on the course material."
                data = {
                    "in_material": True,
                    "language": "ar" if has_arabic else "en",
                    "answer": summary,
                    "source_topic_ids": [first_tid] if first_tid else [],
                }
        else:
            data = {}

        validated = schema.model_validate(data)
        usage = {"prompt_tokens": 100, "output_tokens": 50}
        return validated, usage, model

    async def generate_json(self, system: str, user: str, model: str, temperature: float, max_output_tokens: int, schema: type[BaseModel], response_schema: dict | None = None, **kwargs) -> tuple[BaseModel, dict[str, int], str]:
        return await self._execute(user, model, schema)

    async def generate_json_from_pdf(self, system: str, user: str, pdf_bytes: bytes, model: str, temperature: float, max_output_tokens: int, schema: type[BaseModel], response_schema: dict | None = None, **kwargs) -> tuple[BaseModel, dict[str, int], str]:
        return await self._execute(user, model, schema)
