from app.extractors.text_normalization import repair_line_hyphenation
import re
from typing import Optional, List, Dict, Any
from .name_extractor import extract_fullname, extract_all_name_candidates, _normalize_name, is_valid_name
from .email_extractor import extract_email, extract_all_emails, _clean_email, is_valid_email
from .phone_extractor import extract_phone, extract_all_phones, _clean_phone, is_valid_phone
from .location_extractor import extract_location, extract_applicant_address
from .experience_extractor import (
    extract_experience, extract_years_experience, extract_experience_years_float,
    extract_experience_entries, extract_job_title, extract_company,
    extract_relevance, extract_structured_experience
)
from .education_extractor import (
    extract_education, extract_highest_degree, extract_education_entries,
    extract_degree_title, extract_institution, extract_structured_education
)
from .skills_extractor import extract_skills, extract_skills_list, extract_structured_skills
from .certifications_extractor import extract_certifications, extract_structured_certifications
from .section_parser import split_into_sections
from ..nlp.nlp_engine import extract_all as nlp_extract_all


def _generate_summary(data: dict) -> str:
    """
    Generate a rich, professional executive summary from extracted resume data.
    Synthesizes name, location, role, experience, education, skills, and certifications.
    """
    parts = []

    name = data.get("fullname", "The candidate")
    years = data.get("years_experience", 0)
    job_title = data.get("job_title", "")
    company = data.get("company", "")
    location = data.get("location", "")
    highest_attainment = data.get("highest_educational_attainment", "")
    degree = data.get("degree") or data.get("highest_degree", "")
    institution = data.get("institution") or data.get("college", "")
    skills_raw = data.get("skills", "")
    certifications_raw = data.get("certifications", "")

    # 1. Identity, target title, location & experience
    loc_clause = f" based in {location}" if location and location != "Philippines" else ""
    valid_title = job_title and job_title.lower() not in {"experience", "work experience", "professional experience", "employment history", "work history"}
    if valid_title and years and years > 0:
        parts.append(
            f"{name} is an experienced {job_title}{loc_clause} with over {years} years of professional experience."
        )
    elif valid_title:
        parts.append(f"{name} is a dedicated {job_title}{loc_clause}.")
    elif years and years > 0 and degree:
        parts.append(
            f"{name} is a qualified professional{loc_clause} with {years} years of experience and background in {degree}."
        )
    elif years and years > 0:
        parts.append(f"{name} is a qualified professional{loc_clause} with {years} years of industry experience.")
    elif degree:
        parts.append(f"{name} is an applicant{loc_clause} with educational credentials in {degree}.")
    else:
        parts.append(f"{name} is a qualified candidate{loc_clause}.")

    # 2. Education highlight
    if degree and institution:
        parts.append(f"Holds a degree in {degree} from {institution}.")
    elif degree:
        parts.append(f"Holds a degree in {degree}.")
    elif highest_attainment and highest_attainment != "Unknown":
        parts.append(f"Highest educational attainment is {highest_attainment}.")

    # 3. Employment & Experience highlight
    if company and valid_title:
        parts.append(f"Most recently served as {job_title} at {company}.")
    elif data.get("work_experiences"):
        top_exp = data["work_experiences"][0]
        r = top_exp.get("job_title") or top_exp.get("role", "")
        c = top_exp.get("company_name") or top_exp.get("company", "")
        if r and c:
            parts.append(f"Career highlights include serving as {r} at {c}.")
        elif r:
            parts.append(f"Career highlights include serving as {r}.")

    # 4. Skills highlight (uses skills_details if available)
    skills_details = data.get("skills_details", {})
    if isinstance(skills_details, dict) and skills_details.get("skills"):
        all_skills = [s["skill_name"] for s in skills_details["skills"]]
        hard_skills = [s["skill_name"] for s in skills_details["skills"] if s.get("category") == "Hard Skills"]
        tools = [s["skill_name"] for s in skills_details["skills"] if s.get("category") == "Tools & Machinery"]
        
        featured = hard_skills[:4] + tools[:2]
        if not featured:
            featured = all_skills[:6]
        parts.append(f"Core competencies include {', '.join(featured)}, among {len(all_skills)} verified proficiencies.")
    elif skills_raw:
        skill_list = [s.strip() for s in skills_raw.split('|') if s.strip()]
        if len(skill_list) >= 4:
            parts.append(f"Core competencies include {', '.join(skill_list[:5])}, among {len(skill_list)} recorded proficiencies.")
        elif skill_list:
            parts.append(f"Proficient in {', '.join(skill_list)}.")

    # 5. Certifications & Licenses highlight
    cert_details = data.get("certifications_details", {})
    if isinstance(cert_details, dict) and cert_details.get("certifications"):
        certs = cert_details["certifications"]
        prc_gov = [c["canonical_name"] for c in certs if c.get("category") == "PRC / Government License"]
        tesda = [c["canonical_name"] for c in certs if c.get("category") == "TESDA National Certificate"]
        safety = [c["canonical_name"] for c in certs if c.get("category") == "Safety & Compliance"]
        it_prof = [c["canonical_name"] for c in certs if c.get("category") == "IT & Professional Certification"]
        
        notable = prc_gov + tesda + safety + it_prof
        if notable:
            parts.append(f"Credentials and certifications include {', '.join(notable[:3])}.")
        else:
            names = [c["canonical_name"] for c in certs[:3]]
            parts.append(f"Credentials include {', '.join(names)}.")
    elif certifications_raw:
        cert_list = [c.strip() for c in certifications_raw.split('|') if c.strip()]
        if cert_list:
            parts.append(f"Credentials include {', '.join(cert_list[:3])}.")

    return " ".join(parts)


def _post_process(data: dict) -> dict:
    """
    Post-processing quality pass on extracted data.
    - Cleans up empty/whitespace-only fields
    - Ensures consistency and validates values
    """
    from app.services.requirement_rules import is_no_value, clean_list_items

    string_fields = [
        "fullname", "email", "phone", "location", "job_title", "company",
        "relevance", "experience", "education", "degree", "highest_degree",
        "institution", "college", "skills", "certifications", "summary"
    ]
    for key in string_fields:
        if key in data and isinstance(data[key], str):
            val = data[key].strip()
            val = re.sub(r'\s*\|\s*\|\s*', ' | ', val)
            val = val.strip(' |')
            if key in {"skills", "certifications", "education", "degree", "highest_degree", "institution", "college", "company", "job_title", "experience"} and is_no_value(val):
                val = ""
            data[key] = val

    if isinstance(data.get("skills_list"), list):
        data["skills_list"] = clean_list_items(data["skills_list"])
    if isinstance(data.get("certifications_list"), list):
        data["certifications_list"] = clean_list_items(data["certifications_list"])

    # Validate email
    email = data.get("email", "")
    if email:
        cleaned_em = _clean_email(email)
        if not cleaned_em or not is_valid_email(cleaned_em):
            data["email"] = ""
        else:
            data["email"] = cleaned_em

    if not data.get("email") and data.get("emails"):
        for alt in data["emails"]:
            cleaned_alt = _clean_email(alt)
            if cleaned_alt and is_valid_email(cleaned_alt):
                data["email"] = cleaned_alt
                break

    # Validate phone
    phone = data.get("phone", "")
    if phone:
        cleaned_ph = _clean_phone(phone)
        if not cleaned_ph or not is_valid_phone(cleaned_ph):
            data["phone"] = ""
        else:
            data["phone"] = cleaned_ph

    if not data.get("phone") and data.get("phones"):
        for alt in data["phones"]:
            cleaned_alt = _clean_phone(alt)
            if cleaned_alt and is_valid_phone(cleaned_alt):
                data["phone"] = cleaned_alt
                break

    # Validate years_experience
    years = data.get("years_experience", 0)
    if not isinstance(years, int) or years < 0:
        data["years_experience"] = 0
    elif years > 50:
        data["years_experience"] = 50

    # Validate highest_degree
    valid_degrees = {
        "DOCTORATE", "MASTER", "BACHELOR", "ASSOCIATE",
        "DIPLOMA/VOCATIONAL", "VOCATIONAL", "SENIOR HIGH SCHOOL",
        "HIGH SCHOOL", "ELEMENTARY", ""
    }
    if data.get("highest_degree", "") not in valid_degrees:
        data["highest_degree"] = ""

    # Ensure institution and college match
    if not data.get("college") and data.get("institution"):
        data["college"] = data["institution"]
    elif not data.get("institution") and data.get("college"):
        data["institution"] = data["college"]

    # Strip placeholder no-value tokens (e.g. "None", "N/A", "Wala", "Degree: N/A") from extracted fields
    from app.services.requirement_rules import is_no_value

    def _is_placeholder_value(val: str) -> bool:
        stripped = re.sub(
            r"^(?:company|employer|organization|job\s*title|position|role|"
            r"degree(?:\s*/\s*course)?|course|major|program|college|institution|"
            r"school|university|certifications?|licenses?|education|experience|skills?)"
            r"\s*[:\-]\s*",
            "",
            val.strip(),
            flags=re.IGNORECASE,
        ).strip()
        return not stripped or is_no_value(stripped)

    for key in (
        "company",
        "job_title",
        "degree",
        "highest_educational_attainment",
        "college",
        "institution",
        "certifications",
        "education",
        "experience",
        "skills",
    ):
        val = data.get(key)
        if isinstance(val, str):
            if _is_placeholder_value(val):
                data[key] = ""
            elif key == "skills" and "|" in val:
                segs = [s.strip() for s in val.split("|") if s.strip() and not _is_placeholder_value(s)]
                data[key] = " | ".join(segs)

    for list_key in ("skills_list", "certifications_list"):
        items = data.get(list_key)
        if isinstance(items, list):
            cleaned_items = []
            for item in items:
                if isinstance(item, str):
                    if not _is_placeholder_value(item):
                        cleaned_items.append(item)
                elif isinstance(item, dict):
                    label = item.get("name") or item.get("title") or item.get("certification") or ""
                    if not (isinstance(label, str) and label.strip() and _is_placeholder_value(label)):
                        cleaned_items.append(item)
                elif item:
                    cleaned_items.append(item)
            data[list_key] = cleaned_items

    return data


def _extract_section_bullet_items(section_text: str, max_items: int = 15) -> list[str]:
    if not section_text or not section_text.strip():
        return []
    items: list[str] = []
    seen: set[str] = set()
    for raw_ln in section_text.splitlines():
        clean = re.sub(r'^(?:[•\-–—▪►✓*·]|\(?\d{1,2}[\.\)])\s*', '', raw_ln.strip()).strip()
        if len(clean) < 3:
            continue
        if re.match(r'^(?:none|n/?a|not\s+applicable)$', clean, re.I):
            continue
        key = clean.lower()
        if key not in seen:
            seen.add(key)
            items.append(clean[:220])
            if len(items) >= max_items:
                break
    return items


def _extract_profile_links(text: str, max_items: int = 8) -> list[str]:
    if not text:
        return []
    url_re = re.compile(
        r'(?:https?://)?(?:www\.)?(?:'
        r'linkedin\.com/in/[A-Za-z0-9\-_%./]+|'
        r'github\.com/[A-Za-z0-9\-_.]+(?:/[A-Za-z0-9\-_.]+)?|'
        r'gitlab\.com/[A-Za-z0-9\-_.]+|'
        r'orcid\.org/[0-9\-X]+|'
        r'scholar\.google\.[a-z.]+/citations[^\s,;)]+|'
        r'behance\.net/[A-Za-z0-9\-_.]+|'
        r'dribbble\.com/[A-Za-z0-9\-_.]+|'
        r'kaggle\.com/[A-Za-z0-9\-_.]+'
        r')',
        re.IGNORECASE,
    )
    links: list[str] = []
    seen: set[str] = set()
    for m in url_re.finditer(text):
        u = m.group(0).rstrip('.,;)>]')
        key = u.lower()
        if key not in seen:
            seen.add(key)
            links.append(u[:180])
            if len(links) >= max_items:
                break
    return links


def _extract_cv_additional_sections(text: str, sections: dict) -> dict:
    """
    Extract rich CV and resume sections locally via NLP/section parsing:
    projects, trainings & seminars, awards & honors, languages, publications,
    professional affiliations, and profile links.
    """
    raw_projects = _extract_section_bullet_items(sections.get("PROJECTS", ""), max_items=10)
    projects = [{"name": p, "role": "", "technologies": [], "summary": "", "source": "local_nlp"} for p in raw_projects]

    trainings = _extract_section_bullet_items(sections.get("TRAINING", ""), max_items=15)
    awards = _extract_section_bullet_items(sections.get("AWARDS", ""), max_items=12)

    raw_langs = sections.get("LANGUAGES", "")
    languages: list[str] = []
    if raw_langs and raw_langs.strip():
        seen_lang: set[str] = set()
        for piece in re.split(r'[\n,|•;]+', raw_langs):
            clean = re.sub(r'^[\-–—▪►✓*·\s]+', '', piece.strip()).strip()
            if 2 <= len(clean) <= 60 and clean.lower() not in seen_lang:
                seen_lang.add(clean.lower())
                languages.append(clean)
                if len(languages) >= 10:
                    break

    publications = _extract_section_bullet_items(sections.get("PUBLICATIONS", ""), max_items=12)
    affiliations = _extract_section_bullet_items(sections.get("AFFILIATIONS", ""), max_items=10)
    links = _extract_profile_links(text, max_items=8)

    return {
        "projects": projects,
        "trainings_and_seminars": trainings,
        "awards_and_honors": awards,
        "languages": languages,
        "publications": publications,
        "professional_affiliations": affiliations,
        "links_and_profiles": links,
        "key_achievements": [],
    }


def _cross_validate(data: dict, sections: dict) -> dict:
    """
    Cross-validate extracted data using section awareness.
    Uses parsed sections to fill gaps left by individual extractors.
    """
    # If education is empty but section has actual academic content, recheck
    if not data.get("education") and sections.get("EDUCATION"):
        edu_section = sections["EDUCATION"].strip()
        if edu_section and len(edu_section) > 5 and re.search(
            r'\b(?:bachelor|master|doctor|associate|diploma|vocational|technical\s+course|'
            r'university|college|school|institute|academy|polytechnic|tesda|bs|ba|shs|stem|abm|humss|tvl)\b',
            edu_section,
            re.I,
        ):
            data["education"] = edu_section[:1500]

    # If experience is empty but section has content, fallback
    if not data.get("experience") and sections.get("EXPERIENCE"):
        exp_section = sections["EXPERIENCE"].strip()
        if exp_section and len(exp_section) > 10:
            lines = [l.strip() for l in exp_section.split('\n') if l.strip()]
            if lines:
                data["experience"] = " | ".join(lines[:25])

    # If certifications empty but certifications/training/awards section exists, scan it
    if not data.get("certifications"):
        cert_sec = (
            sections.get("CERTIFICATIONS")
            or sections.get("TRAINING")
            or sections.get("AWARDS")
            or ""
        ).strip()
        if cert_sec and len(cert_sec) > 3:
            fallback_items = [
                re.sub(r'^(?:[•\-–—▪►✓*]|\(?\d{1,2}[\.\)])\s*', '', l.strip()).strip()
                for l in cert_sec.split('\n')
            ]
            fallback_items = [
                item for item in fallback_items
                if len(item) >= 3
                and not re.match(r'^(?:none|n/?a|not\s+applicable|(?:19|20)\d{2})$', item, re.I)
            ]
            if fallback_items:
                data["certifications"] = " | ".join(fallback_items[:50])
                if not data.get("certifications_list"):
                    data["certifications_list"] = fallback_items[:50]

    # If email is empty, re-scan PERSONAL/CONTACT section
    if not data.get("email") and sections.get("PERSONAL"):
        personal_section = sections["PERSONAL"].strip()
        fallback_email = extract_email(personal_section, candidate_name=data.get("fullname", ""))
        if fallback_email:
            data["email"] = fallback_email
            emails_list = data.setdefault("emails", [])
            if fallback_email not in emails_list:
                emails_list.insert(0, fallback_email)
            data["all_emails"] = emails_list

    # If phone is empty, re-scan PERSONAL/CONTACT section
    if not data.get("phone") and sections.get("PERSONAL"):
        personal_section = sections["PERSONAL"].strip()
        fallback_phone = extract_phone(personal_section)
        if fallback_phone:
            data["phone"] = fallback_phone
            phones_list = data.setdefault("phones", [])
            if fallback_phone not in phones_list:
                phones_list.insert(0, fallback_phone)
    # If fullname is empty, re-scan PERSONAL/CONTACT section
    if not data.get("fullname") and sections.get("PERSONAL"):
        personal_section = sections["PERSONAL"].strip()
        fallback_name = extract_fullname(personal_section)
        if fallback_name:
            data["fullname"] = fallback_name
            names_list = data.setdefault("names", [])
            if fallback_name not in names_list:
                names_list.insert(0, fallback_name)
            data["all_names"] = names_list

    from app.services.requirement_rules import is_no_value

    # If company is empty, check work_experiences / experience_details / EXPERIENCE section
    if not data.get("company"):
        for exp in data.get("work_experiences", []):
            c = exp.get("company_name") or exp.get("company")
            if c and len(c) > 2 and not is_no_value(c):
                data["company"] = c
                break
        if not data.get("company"):
            for exp in data.get("experience_details", []):
                c = exp.get("company_name") or exp.get("company")
                if c and len(c) > 2 and not is_no_value(c):
                    data["company"] = c
                    break
        if not data.get("company") and sections.get("EXPERIENCE"):
            c = extract_company(sections["EXPERIENCE"])
            if c and not is_no_value(c):
                data["company"] = c

    # If degree is empty, check education_entries / education_details / EDUCATION section
    if not data.get("degree"):
        for edu in data.get("education_entries", []):
            d = edu.get("degree_or_course") or edu.get("degree") or edu.get("raw_degree_or_course")
            if d and len(d) > 3 and not is_no_value(d):
                data["degree"] = d
                break
        if not data.get("degree"):
            for edu in data.get("education_details", []):
                d = edu.get("degree")
                if d and len(d) > 3 and not is_no_value(d):
                    data["degree"] = d
                    break
        if not data.get("degree") and sections.get("EDUCATION"):
            d = extract_degree_title(sections["EDUCATION"])
            if d and not is_no_value(d):
                data["degree"] = d

    return data


def _has_explicit_skill_list(full_text: str, extracted_items: list[dict]) -> bool:
    """
    Detect whether the resume contains an explicit skill list or competency
    statement even if section headers were missing or mis-segmented.
    """
    if not full_text or not extracted_items:
        return False

    if re.search(
        r'\b(?:proficient\s+in|skilled\s+in|knowledgeable\s+in|expertise\s+in|'
        r'specializing\s+in|well[\s\-]versed\s+in|tech\s+stack\s*:|'
        r'(?:technical\s+|core\s+|key\s+)?skills\s*(?:used|include|list)?\s*:)\b',
        full_text,
        re.I,
    ):
        return True

    raw_mentions = {
        s["raw_mention"].lower()
        for s in extracted_items
        if s.get("raw_mention") and len(s["raw_mention"].strip()) >= 2
    }
    if len(raw_mentions) < 3:
        return False

    _EXP_VERB_START = re.compile(
        r'^(?:[•\-*▪►✓]\s*)?(?:developed|built|managed|supervised|performed|'
        r'assisted|handled|conducted|prepared|designed|created|led|worked|'
        r'maintained|operated|implemented|executed|engineered|monitored)\b',
        re.I,
    )
    for line in full_text.split('\n'):
        stripped = line.strip()
        if not stripped or (',' not in stripped and '|' not in stripped and '/' not in stripped):
            continue
        if _EXP_VERB_START.match(stripped):
            continue
        line_lower = stripped.lower()
        hits = 0
        for mention in raw_mentions:
            if len(mention) <= 2:
                if re.search(rf'(?<![A-Za-z0-9]){re.escape(mention)}(?![A-Za-z0-9])', line_lower):
                    hits += 1
            elif mention in line_lower:
                hits += 1
        if hits >= 3:
            return True

    return False


def _supplement_skills_from_section(skills_section_text: str, skills_details: dict, skills_list: list[str]) -> list[str]:
    """
    Capture any skills explicitly listed in the SKILLS section that were not
    already matched by the taxonomy engine (e.g. niche tools or domain terms),
    without duplicating already-covered canonical skills.
    """
    if not skills_section_text or not skills_section_text.strip():
        return skills_list

    extracted_items = skills_details.get("extracted_skills", []) if isinstance(skills_details, dict) else []
    covered_terms = set()
    try:
        from .skills_taxonomy import PHILIPPINE_SKILLS_TAXONOMY
    except Exception:
        PHILIPPINE_SKILLS_TAXONOMY = {}

    for item in extracted_items:
        canon = item.get("canonical_skill")
        if canon:
            covered_terms.add(canon.lower())
            meta = PHILIPPINE_SKILLS_TAXONOMY.get(canon, {})
            for al in meta.get("aliases", []):
                al_clean = al.strip().lower()
                if len(al_clean) >= 3:
                    covered_terms.add(al_clean)
        if item.get("raw_mention"):
            covered_terms.add(item["raw_mention"].lower())

    ignore_labels = {
        "skills", "technical skills", "competencies", "core competencies",
        "soft skills", "hard skills", "tools", "technologies", "languages",
        "frameworks", "frameworks & libraries", "databases", "databases & cloud",
        "tools & testing", "software", "none", "n/a", "na", "not applicable",
        "order", "creation", "cancellation", "tracking", "resolution", "detail",
        "attention", "attention to", "remote", "dashboard", "internal", "issue",
        "other", "others", "basic", "good", "strong", "excellent", "proficient",
    }
    category_prefix_re = re.compile(
        r'^([A-Za-z0-9][A-Za-z0-9\s/&\-]{1,35}):\s*(.+)$'
    )
    _NON_SKILL_PREFIX_RE = re.compile(
        r'^(?:role|position|job\s*title|title|company|employer|organization|client|'
        r'project|projects|location|address|email|e-mail|phone|mobile|contact|'
        r'date|dates|duration|period|school|university|college|degree|course|major|'
        r'honors|gpa|name|full\s*name|nationality|citizenship|religion|gender|sex|'
        r'civil\s*status|status|age|birthday|birth\s*date|reference|references|'
        r'summary|objective|description|overview|responsibilities|duties|achievements)$',
        re.I,
    )
    _SKILL_CATEGORY_HINT_RE = re.compile(
        r'\b(?:skill|language|framework|librar|database|cloud|tool|tech|stack|test|'
        r'software|hardware|front|back|mobile|design|office|devops|platform|system|'
        r'os|network|security|data|analytics|erp|crm|engineering|safety|machin|'
        r'equipment|competenc|proficienc|other|additional|core|key|web|program|'
        r'soft|hard|personal|interpersonal|computer|digital|admin|operat|manufactur|'
        r'production|methodolog|ide|version|container|scripting|markup|styling)\w*\b',
        re.I,
    )
    _PROSE_SENTENCE_RE = re.compile(
        r'\b(?:this\s+system|the\s+\w+\s+system|allows\s+\w+\s+to|designed\s+to|'
        r'facilitates\s+the|while\s+providing|ensuring\s+|focusing\s+on|'
        r'collaborated\s+|looking\s+to|streamline\s+|through\s+a\s+|within\s+the\s+|'
        r'for\s+the\s+project|enhance\s+customer|smooth\s+transaction|'
        r'overall\s+system\s+performance|comprehensive\s+dashboard|'
        r'record[\s\-]keeping\s+and\s+official|cancel\s+appointments)\b',
        re.I,
    )
    _NARRATIVE_VERB_START_RE = re.compile(
        r'^(?:implemented|designed|developed|built|created|managed|led|collaborated|'
        r'ensured|ensuring|focusing|focused|providing|provided|allows|allowing|'
        r'streamlined|streamline|facilitated|facilitates|worked|working|assisted|'
        r'handled|performed|conducted|prepared|maintained|operated|supervised|'
        r'monitored|executed|delivered|delivering|looking|seeking|graduated|'
        r'completed|earned|achieved|responsible|dedicated|passionate|motivated|'
        r'utilized|utilizing|integrated|integrating|optimized|optimizing)\b',
        re.I,
    )
    _INSTITUTION_NOISE_RE = re.compile(
        r'\b(?:university|college|colleges|academy|high\s+school|elementary\s+school|'
        r'national\s+high|school\s+of|campus|polytechnic|institute\s+of)\b',
        re.I,
    )
    _PROJECT_OR_ROLE_NOISE_RE = re.compile(
        r'\b(?:barangay|dental\s+system|booking\s+(?:\w+\s+)?system|thrift)\b|'
        r'^(?:(?:junior|senior|lead|associate|assistant|intern|entry[\s\-]level)\s+)?'
        r'(?:full[\s\-]?stack|front[\s\-]?end|back[\s\-]?end|web|software|mobile|'
        r'java|python|react|node\.?js|php|android|ios)\s+(?:developer|engineer|programmer)$',
        re.I,
    )
    _DANGLING_STOP_START_RE = re.compile(
        r'^(?:a|an|the|to|of|in|on|at|by|for|from|with|within|into|onto|through|'
        r'while|their|our|my|his|her|its|this|that|these|those|is|are|was|were|'
        r'be|been|being|who|which|where|when)\b',
        re.I,
    )
    _DANGLING_STOP_END_RE = re.compile(
        r'\b(?:a|an|the|to|of|in|on|at|by|for|from|with|within|into|onto|through|'
        r'while|their|our|my|his|her|its|this|that|these|those|is|are|was|were)$',
        re.I,
    )
    _BROKEN_TRAIL_LETTER_RE = re.compile(r'[a-z]{3,}\s+[a-z]$')

    # Pre-join soft-wrapped lines in PDF/DOCX skills sections (e.g. unclosed parens or wrapped phrases)
    raw_lines = [l.strip() for l in repair_line_hyphenation(skills_section_text).split('\n') if l.strip()]
    merged_lines: list[str] = []
    _CONTINUATION_END_RE = re.compile(
        r'(?:,\s*|\b(?:and|or|to|of|in|for|with|on|by|from|&|issue|admin|remote|device|order|data|customer|product|stock|multi-chat|handling)\s*)$',
        re.I,
    )
    for rl in raw_lines:
        if not merged_lines:
            merged_lines.append(rl)
            continue
        prev = merged_lines[-1]
        prev_starts_bullet = prev.startswith(('•', '-', '*', '▪', '►', '✓'))
        starts_bullet = rl.startswith(('•', '-', '*', '▪', '►', '✓'))
        has_cat_colon = bool(category_prefix_re.match(rl)) and not prev.endswith(',')
        unclosed_paren = prev.count('(') > prev.count(')')
        # Do not glue an unrelated lowercase prose line (e.g. "within the barangay.") onto a short bullet skill (e.g. "-MONGO DB")
        prev_is_complete_short_bullet = (
            prev_starts_bullet
            and len(prev.split()) <= 4
            and not prev.endswith((',', '&', '/', '-'))
            and _CONTINUATION_END_RE.search(prev) is None
        )
        is_continuation = (
            unclosed_paren
            or (
                not starts_bullet
                and not has_cat_colon
                and not prev_is_complete_short_bullet
                and (
                    prev.endswith(',')
                    or _CONTINUATION_END_RE.search(prev) is not None
                    or (rl[0].islower() and not rl.endswith('.'))
                    or rl.startswith(')')
                )
            )
        )
        if is_continuation:
            merged_lines[-1] = f"{prev} {rl}"
        else:
            merged_lines.append(rl)

    added_items: list[str] = []
    existing_lower = {s.lower() for s in skills_list}

    for raw_line in merged_lines:
        line = raw_line.strip()
        if not line:
            continue
        # Strip leading bullet before checking metadata prefixes like "• Role: Full Stack Developer"
        line_no_bullet = re.sub(r'^[•\-*▪►✓·]\s*', '', line).strip()
        m_cat = category_prefix_re.match(line_no_bullet)
        if m_cat:
            prefix_label = m_cat.group(1).strip()
            if _NON_SKILL_PREFIX_RE.match(prefix_label):
                continue
            if _SKILL_CATEGORY_HINT_RE.search(prefix_label):
                line = m_cat.group(2).strip()
            else:
                continue

        # Skip full narrative/prose sentences or corrupted multi-pipe lowercase fragments
        if _PROSE_SENTENCE_RE.search(line):
            continue
        if len(line.split()) >= 10 and (line.endswith('.') or '. ' in line) and line.count(',') < 3 and line.count('|') < 2:
            continue
        if line.count('|') >= 3:
            pipe_chunks = [c.strip() for c in line.split('|') if c.strip()]
            lower_short_chunks = sum(1 for c in pipe_chunks if c.islower() and len(c.split()) <= 3)
            if lower_short_chunks >= 3:
                continue

        # Split on delimiters outside parentheses and on spaced slashes (" / ")
        parts = re.split(r'(?:[,|•*▪►✓\t;]+(?![^()]*\))|\s+/\s+)', line)
        for part in parts:
            item_clean = part.strip(' -•*▪►✓.:')
            item_clean = re.sub(r'^(?:and|or)\s+', '', item_clean, flags=re.I).strip(' -•*▪►✓.:')
            if not item_clean or len(item_clean) < 2 or len(item_clean) > 55:
                continue
            if item_clean.count('(') != item_clean.count(')'):
                continue
            if ':' in item_clean:
                sub_prefix, sub_rest = item_clean.split(':', 1)
                if _NON_SKILL_PREFIX_RE.match(sub_prefix.strip()):
                    continue
                item_clean = sub_rest.strip(' -•*▪►✓.:')
                if not item_clean or len(item_clean) < 2:
                    continue
            if len(item_clean.split()) > 5:
                continue
            item_lower = item_clean.lower()
            if item_lower in ignore_labels or item_lower in existing_lower:
                continue
            from app.services.requirement_rules import is_no_value
            if is_no_value(item_clean):
                continue
            # Filter out section headers, emails, phones, dates, credential IDs, and template instructions
            from .section_parser import detect_section_label
            if detect_section_label(item_clean) is not None:
                continue
            if any(tok in item_lower for tok in ("@", "http", "www.", "[optional", "list computer", "certifications", "trainings", "featured project", "other project", "credential id")):
                continue
            if re.search(r'\b(?:19|20)\d{2}\b|\d{4,}', item_clean):
                continue
            # Filter out prose fragments, schools, job roles, project titles, and mid-word splits
            if (
                _NARRATIVE_VERB_START_RE.search(item_clean)
                or _INSTITUTION_NOISE_RE.search(item_clean)
                or _PROJECT_OR_ROLE_NOISE_RE.search(item_clean)
                or _DANGLING_STOP_START_RE.search(item_clean)
                or _DANGLING_STOP_END_RE.search(item_clean)
                or _BROKEN_TRAIL_LETTER_RE.search(item_clean)
                or _PROSE_SENTENCE_RE.search(item_clean)
            ):
                continue
            # Reject 2-3 char all-lowercase non-taxonomy fragments (e.g. broken word piece "ols", "ugh")
            if item_clean.islower() and len(item_clean) <= 3:
                continue

            # Skip if already covered by an extracted canonical skill or raw mention
            is_covered = item_lower in covered_terms
            if not is_covered:
                for term in covered_terms:
                    if len(term) >= 3:
                        if re.search(rf'(?<![A-Za-z0-9+#.]){re.escape(term)}(?![A-Za-z0-9+#.])', item_lower):
                            is_covered = True
                            break
                        if re.search(rf'(?<![A-Za-z0-9+#.]){re.escape(item_lower)}(?![A-Za-z0-9+#.])', term):
                            is_covered = True
                            break
            if is_covered:
                continue

            formatted = item_clean.title() if item_clean.islower() else item_clean
            if formatted.lower() not in existing_lower:
                existing_lower.add(formatted.lower())
                skills_list.append(formatted)
                added_items.append(formatted)

    if added_items and isinstance(skills_details, dict):
        for sk in added_items:
            entry = {
                "canonical_skill": sk,
                "raw_mention": sk,
                "skill_type": "Hard Skill",
                "domain_category": "Listed Skills Section",
                "source_section": "Skills",
                "extraction_method": "Gazetteer_Exact",
                "confidence_score": 0.90,
            }
            skills_details.setdefault("extracted_skills", []).append(entry)
            skills_details.setdefault("skills", []).append({
                **entry,
                "skill_name": sk,
                "category": "Hard Skill",
            })
            cat_view = skills_details.setdefault("categorized_view", {})
            cat_view.setdefault("hard_skills", []).append(sk)

        total = len(skills_details.get("extracted_skills", []))
        skills_details["total_unique_skills"] = total
        skills_details["total_skills_count"] = total
        if isinstance(skills_details.get("skill_summary_by_type"), dict):
            skills_details["skill_summary_by_type"]["hard_skills_count"] = (
                skills_details["skill_summary_by_type"].get("hard_skills_count", 0) + len(added_items)
            )
        if isinstance(skills_details.get("summary_by_category"), dict):
            skills_details["summary_by_category"]["hard_skills"] = (
                skills_details["summary_by_category"].get("hard_skills", 0) + len(added_items)
            )

    return skills_list


_MFG_CONTEXT_RE = re.compile(
    r'\b(?:manufactur\w*|production|factory|plant|operator|machin\w*|assembly|assembl\w*|'
    r'warehouse|kiln|glazing|tile|ceramic|welding|smaw|tig|fabrication|forklift|'
    r'quality\s+control|qc|maintenance|iso\s*9001|bosh|cosh|industrial|technician)\b',
    re.I,
)
_NON_MFG_CONTEXT_RE = re.compile(
    r'\b(?:software\s+(?:engineer|developer)|web\s+developer|full[\s\-]stack|'
    r'react|fastapi|nurse|registered\s+nurse|teacher|accountant|cpa|call\s+center|bpo)\b',
    re.I,
)
_VAGUE_PHRASES_RE = re.compile(
    r'\b(?:some\s+experience|several\s+years|various|worked\s+(?:in|at|as|before)|'
    r'experienced\s+in|hardworking|fast\s+learner|flexible|willing\s+to\s+learn|'
    r'any\s+(?:position|role|job)|general\s+worker)\b',
    re.I,
)
_VAGUE_ROLE_TITLES = {
    "worker", "helper", "staff", "employee", "operator", "factory worker",
    "production worker", "assistant", "freelancer", "trainee", "crew",
}


def _build_clarification_questions(
    data: dict,
    sections: dict | None = None,
    raw_text: str = "",
) -> dict:
    """
    Detect vague or under-specified resume details and generate follow-up
    clarification questions (e.g. years of manufacturing experience, employer, skills).
    """
    full_text = raw_text or ("\n".join(sections.values()) if sections else "")
    work_exps = data.get("work_experiences") or []
    years_exp = data.get("years_experience") or 0
    total_months = data.get("total_experience_months") or 0
    exp_section = (sections.get("EXPERIENCE") if sections else "") or ""
    job_title = (data.get("job_title") or "").strip()
    company = (data.get("company") or "").strip()
    degree = (data.get("degree") or "").strip()
    institution = (data.get("institution") or "").strip()
    skills_list = data.get("skills_list") or []
    flags = data.get("completeness_flags") or {}

    has_undated_exp = bool(work_exps) and all(
        not e.get("start_date") and not e.get("end_date") and not e.get("duration_months")
        for e in work_exps
    )
    word_count = len(re.findall(r'\b\w+\b', full_text))
    has_vague_phrases = bool(_VAGUE_PHRASES_RE.search(full_text))
    has_mfg_context = bool(_MFG_CONTEXT_RE.search(full_text))
    has_non_mfg_context = bool(_NON_MFG_CONTEXT_RE.search(full_text)) and not has_mfg_context

    reasons: list[str] = []
    questions: list[dict] = []

    needs_exp_years = (years_exp <= 0 and total_months <= 0) and (
        has_undated_exp
        or bool(exp_section.strip())
        or bool(job_title)
        or not flags.get("work_experience", True)
        or has_vague_phrases
        or has_mfg_context
        or word_count < 45
    )

    if needs_exp_years:
        reasons.append("Missing or vague duration / years of work experience.")
        if has_non_mfg_context:
            q_text = "How many years of relevant work experience do you have? (Enter 0 if none)"
            q_id = "clarify_experience_years"
            q_domain = "General"
        else:
            q_text = "How many years of manufacturing experience do you have?"
            q_id = "clarify_manufacturing_experience_years"
            q_domain = "Manufacturing"
        questions.append({
            "id": q_id,
            "field": "years_experience",
            "question": q_text,
            "type": "number",
            "placeholder": "e.g. 2 (enter 0 if none)",
            "required": True,
            "domain": q_domain,
            "reason": "Resume does not state exact dates or total years of experience.",
        })

    vague_role = (
        not flags.get("work_experience", True)
        or (bool(job_title or exp_section.strip()) and not company)
        or (bool(company) and not job_title)
        or (job_title.lower() in _VAGUE_ROLE_TITLES and (not company or not work_exps))
    )
    if vague_role:
        reasons.append("Vague or missing job title, employer, or role responsibilities.")
        questions.append({
            "id": "clarify_role_and_employer",
            "field": "job_title_company",
            "question": "What was your specific job title, employer/company name, and main tasks in your most recent role?",
            "type": "text",
            "placeholder": "e.g. Production Operator at Mariwasa Siam Ceramics (Kiln & QC checks)",
            "required": False,
            "domain": "Manufacturing" if not has_non_mfg_context else "General",
            "reason": "Job title, employer, or responsibilities were vague or omitted.",
        })

    if not flags.get("skills", True) or len(skills_list) == 0 or (bool(reasons) and len(skills_list) < 2):
        reasons.append("No specific tools, machines, or technical skills identified.")
        questions.append({
            "id": "clarify_skills",
            "field": "skills",
            "question": "Which specific machines, tools, processes, or technical skills can you operate or perform?",
            "type": "text",
            "placeholder": "e.g. Machine setup, Quality control, Forklift operation",
            "required": False,
            "domain": "General",
            "reason": "Resume does not clearly list concrete technical or operational skills.",
        })

    if not flags.get("education", True) or (bool(reasons) and bool(degree) and not institution):
        reasons.append("Educational attainment or school details are incomplete.")
        questions.append({
            "id": "clarify_education",
            "field": "education",
            "question": "What is your highest educational attainment (course/strand, school name, and year completed)?",
            "type": "text",
            "placeholder": "e.g. Vocational Diploma / BS Industrial Technology - TESDA Institute (2020)",
            "required": False,
            "domain": "General",
            "reason": "Resume lacks complete school or degree details.",
        })

    is_vague = bool(questions) and (
        needs_exp_years
        or vague_role
        or has_vague_phrases
        or word_count < 35
        or bool(data.get("is_incomplete"))
    )

    return {
        "is_vague": is_vague,
        "needs_clarification": bool(questions),
        "clarification_reasons": list(dict.fromkeys(reasons)),
        "clarification_questions": questions,
        "followup_questions": questions,
    }


def assess_resume_completeness(data: dict, sections: Optional[dict] = None, raw_text: Optional[str] = None) -> dict:
    """
    Evaluates whether the resume contains all essential core sections:
      1. Personal & Contact Information (Candidate Name + Email or Phone)
      2. Work Experience (Prior employment, roles, or relevant history)
      3. Education (Academic degrees, vocational courses, or schooling)
      4. Skills (Technical, soft, or functional competencies)

    If any core section is missing (TC-RES-013 / REQ006):
      - Marks is_incomplete = True, is_complete = False, completeness_status = "Incomplete"
      - Enforces that missing section fields remain cleanly empty (no bleeding or hallucinated placeholders)
      - Records missing section names in `missing_sections` (e.g. ["Work Experience"])
      - Records granular missing fields in `missing_fields`
      - Calculates a completeness_score (0.0 - 100.0)
    """
    missing_sections: list[str] = []
    missing_fields: list[str] = []
    notes: list[str] = []

    # ── 1. Personal & Contact Information Assessment ─────────────────────────
    fullname = (data.get("fullname") or data.get("name") or data.get("candidate_name") or "").strip()
    email = (data.get("email") or data.get("candidate_email") or "").strip()
    phone = (data.get("phone") or data.get("candidate_phone") or "").strip()

    has_name = bool(fullname and len(fullname) >= 3)
    has_contact = bool(email or phone)
    has_personal = has_name and has_contact

    if not has_personal:
        missing_sections.append("Contact Information" if has_name else "Personal Information")
        if not has_name:
            missing_fields.append("fullname")
            notes.append("Missing candidate name")
        if not email:
            missing_fields.append("email")
            notes.append("Missing contact email")
        if not phone:
            missing_fields.append("phone")
            notes.append("Missing contact phone number")

    # ── 2. Work Experience Assessment ─────────────────────────────────────────
    work_exps = data.get("work_experiences") or []
    exp_details = data.get("experience_details") or []
    job_title = (data.get("job_title") or "").strip()
    company = (data.get("company") or "").strip()
    exp_section = sections.get("EXPERIENCE", "").strip() if sections else ""

    # Check for empty / placeholder sections like "N/A", "None", "Fresh Graduate with no experience"
    placeholder_exp = bool(re.search(r'^(?:none\.?|n/?a\.?|not\s+applicable\.?|no\s+(?:prior\s+|work\s+)?experience\.?|fresh\s+graduate(?:\s*[-–—:(]\s*no\s+(?:prior\s+|work\s+)?experience\)?|\s+with\s+no\s+(?:prior\s+|work\s+)?experience)?)$', exp_section, re.I))
    has_other_headers_for_exp = bool(sections and any(k in sections for k in ("EDUCATION", "SKILLS", "CERTIFICATIONS")))
    if has_other_headers_for_exp and not exp_section and not work_exps:
        has_work_experience = False
    else:
        has_work_experience = (
            bool(work_exps or exp_details or (job_title and company))
            and not placeholder_exp
            and (bool(work_exps) or bool(exp_details) or (bool(exp_section) and len(exp_section) > 15))
        )

    if not has_work_experience:
        missing_sections.append("Work Experience")
        missing_fields.extend(["work_experiences", "job_title", "company", "experience"])
        notes.append("Missing Work Experience section: no prior employment or work history entries found.")
        # Ensure missing section fields are cleanly empty
        data["work_experiences"] = []
        data["experience_details"] = []
        data["job_title"] = ""
        data["company"] = ""
        data["experience"] = ""
        explicit_exp_months = int(data.get("explicit_experience_months") or 0)
        if placeholder_exp or explicit_exp_months <= 0:
            data["years_experience"] = 0
            data["years_experience_float"] = 0.0
            data["total_experience_months"] = 0
        data["relevance"] = ""

    # ── 3. Education Assessment ───────────────────────────────────────────────
    edu_entries = data.get("education_entries") or []
    edu_details = data.get("education_details") or []
    degree = (data.get("degree") or data.get("candidate_degree") or "").strip()
    institution = (data.get("institution") or data.get("college") or "").strip()
    education_str = (data.get("education") or "").strip()
    edu_section = sections.get("EDUCATION", "").strip() if sections else ""

    from app.services.requirement_rules import is_no_value
    placeholder_edu = bool(edu_section) and (is_no_value(edu_section) or bool(re.search(r'^(?:none|n/?a|not\s+applicable)$', edu_section, re.I)))
    has_other_headers_for_edu = bool(sections and any(k in sections for k in ("EXPERIENCE", "SKILLS", "CERTIFICATIONS")))
    if has_other_headers_for_edu and not edu_section:
        has_education = False
    else:
        has_education = (
            bool(edu_entries or edu_details or degree or institution or education_str)
            and not placeholder_edu
            and (bool(edu_entries) or bool(edu_details) or (bool(edu_section) and len(edu_section) > 10) or bool(degree and institution))
        )

    if not has_education:
        missing_sections.append("Education")
        missing_fields.extend(["education_entries", "degree", "institution", "education"])
        notes.append("Missing Education section: no academic qualifications or schooling records found.")
        # Ensure missing section fields are cleanly empty
        data["education_entries"] = []
        data["education_details"] = []
        data["degree"] = ""
        data["highest_degree"] = ""
        data["institution"] = ""
        data["college"] = ""
        data["education"] = ""
        data["highest_educational_attainment"] = ""

    # ── 4. Skills Assessment ──────────────────────────────────────────────────
    skills_list = data.get("skills_list") or []
    skills_str = (data.get("skills") or "").strip()
    skills_details = data.get("skills_details") or {}
    skills_section_present = bool(sections and "SKILLS" in sections)
    skills_section = sections.get("SKILLS", "").strip() if sections else ""
    has_extracted_skills = bool(skills_list or (skills_str and not is_no_value(skills_str) and len(skills_str) > 2))

    placeholder_skills = bool(skills_section) and (is_no_value(skills_section) or bool(re.search(r'^(?:none|n/?a|not\s+applicable)\.?$', skills_section, re.I)))
    has_other_headers_for_skills = bool(sections and any(k in sections for k in ("EXPERIENCE", "EDUCATION", "CERTIFICATIONS")))

    if placeholder_skills:
        has_skills = False
    elif skills_section:
        has_skills = has_extracted_skills or len(re.sub(r'[^a-zA-Z0-9]', '', skills_section)) >= 2
    elif has_other_headers_for_skills:
        extracted_items = skills_details.get("extracted_skills", []) if isinstance(skills_details, dict) else []
        from_skills_sec = any(s.get("source_section") == "Skills" for s in extracted_items)
        non_exp_skills = [
            s for s in extracted_items
            if s.get("source_section") in ("Skills", "Summary", "Projects", "Languages", "General")
        ]
        full_text_for_check = raw_text or ("\n".join(sections.values()) if sections else "")
        has_explicit_skill_list = _has_explicit_skill_list(full_text_for_check, extracted_items)
        has_skills = has_extracted_skills and (
            skills_section_present
            or from_skills_sec
            or len(non_exp_skills) >= 2
            or has_explicit_skill_list
        )
    else:
        has_skills = has_extracted_skills

    if not has_skills:
        missing_sections.append("Skills")
        missing_fields.extend(["skills_list", "skills"])
        notes.append("Missing Skills section: no skills or competencies identified.")
        # Ensure missing section fields are cleanly empty
        data["skills_list"] = []
        data["skills"] = ""
        data["skills_details"] = {}
        data["skills_array"] = []

    # ── Completeness calculation ──────────────────────────────────────────────
    core_flags = {
        "personal_info": has_personal,
        "work_experience": has_work_experience,
        "education": has_education,
        "skills": has_skills,
    }

    total_core = len(core_flags)
    present_core = sum(1 for v in core_flags.values() if v)
    completeness_score = round((present_core / float(total_core)) * 100.0, 1)

    is_incomplete = len(missing_sections) > 0
    is_complete = not is_incomplete
    completeness_status = "Incomplete" if is_incomplete else "Complete"

    data["is_incomplete"] = is_incomplete
    data["is_complete"] = is_complete
    data["completeness_status"] = completeness_status
    data["missing_sections"] = missing_sections
    data["missing_fields"] = list(dict.fromkeys(missing_fields))
    data["completeness_flags"] = core_flags
    data["completeness_score"] = completeness_score
    data["completeness_notes"] = notes

    clarification = _build_clarification_questions(data, sections=sections, raw_text=raw_text)
    data.update(clarification)

    return data


def extract_content(text: str) -> dict:
    """
    Main content extraction pipeline.
    Extracts all structured details from resume text:
      - full name
      - email address
      - phone number
      - location
      - job title
      - company
      - experience & relevance
      - education/degree
      - institution / college
      - skills (string & list)
      - certifications

    No external LLM is required; runs high-speed rule-based + spaCy NLP pipelines.
    """
    from ..file.file_extractor import clean_raw_text
    text = repair_line_hyphenation(clean_raw_text(text))
    sections = split_into_sections(text)

    # Structured entries
    structured_exp = extract_structured_experience(text)
    work_experiences = structured_exp.get("work_experiences", [])
    explicit_experience_months = int(structured_exp.get("explicit_experience_months") or 0)
    total_experience_months = max(int(structured_exp.get("total_experience_months") or 0), explicit_experience_months)
    exp_entries = extract_experience_entries(text, structured=structured_exp)

    structured_edu = extract_structured_education(text)
    education_entries = structured_edu.get("education_entries", [])
    highest_educational_attainment = structured_edu.get("highest_educational_attainment", "Unknown")
    edu_entries = extract_education_entries(text)

    # Core extractions
    fullname = extract_fullname(text)
    all_names = extract_all_name_candidates(text)
    email = extract_email(text, candidate_name=fullname)
    all_emails = extract_all_emails(text, candidate_name=fullname)
    phone = extract_phone(text)
    all_phones = extract_all_phones(text)
    location_details = extract_applicant_address(text)
    if location_details.get("normalized_location") and location_details["normalized_location"] != "Philippines":
        location = location_details["normalized_location"]
    else:
        location = extract_location(text)

    job_title = extract_job_title(text, exp_entries)
    company = extract_company(text, exp_entries)
    experience_str = extract_experience(text, structured=structured_exp)
    years_experience = extract_years_experience(text, structured=structured_exp)
    years_experience_float = extract_experience_years_float(text, structured=structured_exp)

    skills_details = extract_structured_skills(text)
    skills_list = [s["canonical_skill"] for s in skills_details.get("extracted_skills", [])]
    if sections.get("SKILLS"):
        skills_list = _supplement_skills_from_section(sections["SKILLS"], skills_details, skills_list)
    skills_str = " | ".join(skills_list[:100]) if skills_list else ""

    relevance = extract_relevance(text, years_experience, job_title, skills_str)

    degree_title = extract_degree_title(text, edu_entries)
    highest_degree = extract_highest_degree(text)
    institution = extract_institution(text, edu_entries)
    education_str = extract_education(text)
    certifications_details = extract_structured_certifications(text)
    certifications_list = [c["canonical_name"] for c in certifications_details.get("certifications", [])]
    certifications_str = " | ".join(certifications_list[:50]) if certifications_list else extract_certifications(text)

    data = {
        # Personal Information
        "fullname": fullname,
        "names": all_names,
        "all_names": all_names,
        "email": email,
        "emails": all_emails,
        "all_emails": all_emails,
        "phone": phone,
        "phones": all_phones,
        "all_phones": all_phones,
        "location": location,
        "location_details": location_details,

        # Job & Experience Details
        "job_title": job_title,
        "company": company,
        "experience": experience_str,
        "experience_details": exp_entries,
        "work_experiences": work_experiences,
        "total_experience_months": total_experience_months,
        "explicit_experience_months": explicit_experience_months,
        "years_experience": years_experience,
        "years_experience_float": years_experience_float,
        "relevance": relevance,

        # Education Details
        "degree": degree_title,
        "highest_degree": highest_degree,
        "institution": institution,
        "college": institution,  # alias for frontend/DB compatibility
        "education": education_str,
        "education_details": edu_entries,
        "education_entries": education_entries,
        "highest_educational_attainment": highest_educational_attainment,

        # Skills & Certifications
        "skills": skills_str,
        "skills_list": skills_list,
        "skills_details": skills_details,
        "certifications": certifications_str,
        "certifications_list": certifications_list,
        "certifications_details": certifications_details,

        # Rich CV & Extended Profile Sections (merged further with Gemini when available)
        **_extract_cv_additional_sections(text, sections),
    }

    # Run unified NLP engine for NER entities
    try:
        nlp_out = nlp_extract_all(text)
        ents = nlp_out.get("entities")
        if ents:
            data["nlp_entities"] = ents
    except Exception:
        pass

    # Cross-validate using section boundaries
    data = _cross_validate(data, sections)

    # Post-process for cleanliness and validation
    data = _post_process(data)

    # Assess completeness against core resume sections (TC-RES-013 / REQ006)
    data = assess_resume_completeness(data, sections, raw_text=text)

    # Generate summary from validated/finalized extracted data
    data["summary"] = _generate_summary(data).strip()

    return data


def format_resume_display(data: dict) -> str:
    """
    Renders an exhaustive, beautifully formatted text display of all resume data
    extracted by the newly engineered specialized extractors.
    """
    lines = []
    bar = "=" * 80

    lines.append(bar)
    lines.append("                  PHILIPPINE RESUME CONTENT EXTRACTION REPORT")
    lines.append(bar)

    # 1. Personal & Contact Information
    lines.append("\n[1. PERSONAL & CONTACT INFORMATION]")
    lines.append(f"  • Full Name:       {data.get('fullname') or 'Not detected'}")
    if data.get("names") and len(data["names"]) > 1:
        alt_names = [n for n in data["names"] if n != data.get("fullname")]
        if alt_names:
            lines.append(f"  • Alternate Names: {', '.join(alt_names)}")
    lines.append(f"  • Primary Email:   {data.get('email') or 'Not detected'}")
    if data.get("emails") and len(data["emails"]) > 1:
        alt_emails = [e for e in data["emails"] if e != data.get("email")]
        if alt_emails:
            lines.append(f"  • Alternate Emails:{', '.join(alt_emails)}")
    lines.append(f"  • Primary Phone:   {data.get('phone') or 'Not detected'}")
    if data.get("phones") and len(data["phones"]) > 1:
        alt_phones = [p for p in data["phones"] if p != data.get("phone")]
        if alt_phones:
            lines.append(f"  • Alternate Phones:{', '.join(alt_phones)}")

    loc_det = data.get("location_details", {})
    lines.append(f"  • Primary Location:{data.get('location') or 'Not detected'}")
    if isinstance(loc_det, dict) and loc_det.get("city_or_municipality"):
        details_str = f"City: {loc_det.get('city_or_municipality')}"
        if loc_det.get("barangay"):
            details_str += f" | Brgy: {loc_det.get('barangay')}"
        if loc_det.get("province"):
            details_str += f" | Province: {loc_det.get('province')}"
        if loc_det.get("region"):
            details_str += f" | Region: {loc_det.get('region')}"
        lines.append(f"  • Location Detail: {details_str}")

    # 2. Professional Experience
    lines.append("\n[2. WORK EXPERIENCE & CAREER HISTORY]")
    lines.append(f"  • Target / Role:   {data.get('job_title') or 'Not detected'}")
    lines.append(f"  • Employer:        {data.get('company') or 'Not detected'}")
    lines.append(f"  • Experience:      {data.get('years_experience', 0)} years ({data.get('total_experience_months', 0)} months)")

    work_exps = data.get("work_experiences", [])
    if work_exps:
        lines.append("  • Granular Positions:")
        for idx, exp in enumerate(work_exps, 1):
            role = exp.get("job_title") or exp.get("role") or "Role not specified"
            comp = exp.get("company_name") or exp.get("company") or "Company not specified"
            loc = f" ({exp.get('location')})" if exp.get("location") else ""
            dates = f"{exp.get('start_date', '')} - {exp.get('end_date', '')}".strip(" -")
            dur = f" ({exp.get('duration_months')} mos)" if exp.get("duration_months") else ""
            emp_type = f" [{exp.get('employment_type')}]" if exp.get("employment_type") else ""
            lines.append(f"    {idx}. {role} at {comp}{loc}{emp_type}")
            if dates:
                lines.append(f"       Period: {dates}{dur}")
            resps = exp.get("responsibilities") or exp.get("highlights") or []
            if resps:
                for h in resps[:2]:
                    lines.append(f"       - {h}")
    elif data.get("experience"):
        lines.append(f"  • Summary of Roles: {data.get('experience')}")

    # 3. Educational Attainment
    lines.append("\n[3. EDUCATIONAL BACKGROUND]")
    lines.append(f"  • Attainment Level:{data.get('highest_educational_attainment') or data.get('highest_degree') or 'Not detected'}")
    lines.append(f"  • Degree / Program:{data.get('degree') or 'Not detected'}")
    lines.append(f"  • Institution:     {data.get('institution') or data.get('college') or 'Not detected'}")

    edu_entries = data.get("education_entries", [])
    if edu_entries:
        lines.append("  • Granular Education History:")
        for idx, edu in enumerate(edu_entries, 1):
            deg = edu.get("degree_or_course") or edu.get("degree") or "Program not specified"
            inst = edu.get("institution_name") or edu.get("institution") or "School not specified"
            yr_val = edu.get("year") or f"{edu.get('start_year', '')} - {edu.get('end_year', '')}".strip(" -")
            yr = f" ({yr_val})" if yr_val else ""
            honors_val = edu.get("honors") or (", ".join(edu.get("honors_and_awards", [])) if edu.get("honors_and_awards") else "")
            hon = f" - Honors: {honors_val}" if honors_val else ""
            lines.append(f"    {idx}. {deg} — {inst}{yr}{hon}")

    # 4. Skills Inventory
    lines.append("\n[4. SKILLS & COMPETENCIES INVENTORY]")
    skills_det = data.get("skills_details", {})
    if isinstance(skills_det, dict) and skills_det.get("summary_by_category"):
        lines.append(f"  • Total Verified Skills: {skills_det.get('total_skills_count', 0)}")
        cat_summary = skills_det.get("summary_by_category", {})
        cat_view = skills_det.get("categorized_view", {})
        for cat_k, cat_v in cat_summary.items():
            cat_skills = cat_view.get(cat_k)
            if not cat_skills and cat_k == "certifications_and_licenses":
                cat_skills = cat_view.get("certifications_and_eligibility", [])
            if not cat_skills:
                cat_skills = [
                    s.get("canonical_skill") or s.get("skill_name")
                    for s in skills_det.get("skills", [])
                    if cat_k in s.get("category", "").lower().replace(" ", "_")
                ]

            label = cat_k.replace("_", " ").title()
            skill_sample = ", ".join(cat_skills[:8]) if cat_skills else "None detected"
            lines.append(f"    - {label:<24} ({cat_v} items): {skill_sample}")
    elif data.get("skills_list"):
        lines.append(f"  • Extracted Skills ({len(data['skills_list'])} items): {', '.join(data['skills_list'][:15])}")
    elif data.get("skills"):
        lines.append(f"  • Extracted Skills: {data.get('skills')}")

    # 5. Certifications & Licenses
    lines.append("\n[5. LICENSES, ELIGIBILITY & CERTIFICATIONS]")
    certs_det = data.get("certifications_details", {})
    if isinstance(certs_det, dict) and certs_det.get("certifications"):
        lines.append(f"  • Total Credentials:   {certs_det.get('total_certifications_count', len(certs_det['certifications']))}")
        for idx, c in enumerate(certs_det["certifications"], 1):
            c_name = c.get("canonical_name")
            cat = c.get("category")
            iss = c.get("issuing_organization")
            status = f" | Status: {c.get('expiration_or_status')}" if c.get("expiration_or_status") else ""
            dt = f" | Date: {c.get('issue_date')}" if c.get("issue_date") else ""
            details = f" | Details: {c.get('credential_id_or_details')}" if c.get("credential_id_or_details") else ""
            method = f" [{c.get('extraction_method')}]" if c.get("extraction_method") else ""
            lines.append(f"    {idx}. [{cat}] {c_name}{method}")
            lines.append(f"       Issuer: {iss}{status}{dt}{details}")
    elif data.get("certifications_list"):
        lines.append(f"  • Credentials ({len(data['certifications_list'])} items): {', '.join(data['certifications_list'])}")
    elif data.get("certifications"):
        lines.append(f"  • Credentials: {data.get('certifications')}")

    # 6. Extended CV & Profile Highlights (Projects, Seminars, Awards, Publications, Languages, Affiliations)
    ext_lines: list[str] = []
    if data.get("document_type"):
        doc_lbl = {"cv": "Curriculum Vitae (CV)", "biodata": "Biodata / PDS", "resume": "Resume"}.get(
            str(data["document_type"]).lower(), str(data["document_type"])
        )
        ext_lines.append(f"  • Document Type:     {doc_lbl}")
    if data.get("career_domain") or data.get("seniority_level"):
        dom_str = " | ".join(p for p in (data.get("career_domain"), data.get("seniority_level")) if p)
        ext_lines.append(f"  • Domain / Level:    {dom_str}")
    if data.get("projects"):
        proj_names = [
            (p.get("name") if isinstance(p, dict) else str(p))
            for p in data["projects"][:6]
            if (p.get("name") if isinstance(p, dict) else str(p))
        ]
        if proj_names:
            ext_lines.append(f"  • Projects ({len(data['projects'])}):        {'; '.join(proj_names)}")
    if data.get("trainings_and_seminars"):
        ext_lines.append(f"  • Trainings/Seminars:{'; '.join(str(x) for x in data['trainings_and_seminars'][:6])}")
    if data.get("awards_and_honors"):
        ext_lines.append(f"  • Awards & Honors:   {'; '.join(str(x) for x in data['awards_and_honors'][:6])}")
    if data.get("publications"):
        ext_lines.append(f"  • Publications ({len(data['publications'])}):   {'; '.join(str(x) for x in data['publications'][:5])}")
    if data.get("languages"):
        ext_lines.append(f"  • Languages:         {', '.join(str(x) for x in data['languages'][:8])}")
    if data.get("professional_affiliations"):
        ext_lines.append(f"  • Affiliations:      {', '.join(str(x) for x in data['professional_affiliations'][:6])}")
    if data.get("links_and_profiles"):
        ext_lines.append(f"  • Links / Profiles:  {', '.join(str(x) for x in data['links_and_profiles'][:5])}")
    if data.get("key_achievements"):
        ext_lines.append(f"  • Key Achievements:  {'; '.join(str(x) for x in data['key_achievements'][:5])}")

    if ext_lines:
        lines.append("\n[6. EXTENDED CV & PROFILE HIGHLIGHTS]")
        lines.extend(ext_lines)

    # 7. Executive Summary
    lines.append("\n[7. SYNTHESIZED EXECUTIVE SUMMARY]")
    lines.append(f"  {data.get('ai_summary') or data.get('summary') or 'No summary generated.'}")

    # 8. Completeness Assessment
    lines.append("\n[8. COMPLETENESS ASSESSMENT]")
    lines.append(f"  • Completeness Status: {data.get('completeness_status', 'Complete')}")
    lines.append(f"  • Completeness Score:  {data.get('completeness_score', 100.0)}%")
    lines.append(f"  • Flagged Incomplete:  {'Yes' if data.get('is_incomplete') else 'No'}")
    if data.get("missing_sections"):
        lines.append(f"  • Missing Sections:    {', '.join(data['missing_sections'])}")
    if data.get("missing_fields"):
        lines.append(f"  • Missing Fields:      {', '.join(data['missing_fields'])}")
    lines.append(f"  • Needs Clarification: {'Yes' if data.get('needs_clarification') else 'No'}")
    for q in data.get("clarification_questions", []):
        lines.append(f"    - Follow-up: {q.get('question')}")
    lines.append(bar)

    return "\n".join(lines)


def display_extracted_content(data: dict) -> None:
    """Prints the structured resume content display report to stdout."""
    print(format_resume_display(data))


if __name__ == "__main__":
    import json

    resume_1_engineering = """
Engr. Juanito Dela Cruz, RCE, RMP
Makati City, Metro Manila | 09171234567 | jdelacruz.ce@gmail.com

PROFESSIONAL EXPERIENCE
Project Civil Engineer
Megawide Construction Corp. - Makati City
March 2021 - Present
- Supervised reinforced concrete foundation works and structural compliance
- Reviewed structural drawings and architectural plans using AutoCAD and Revit

Site Engineer
DMCI Holdings - Pasay City
June 2019 - February 2021
- Performed site inspections and material quantity surveying

EDUCATION
Bachelor of Science in Civil Engineering
University of the Philippines Diliman
2015 - 2019 | Cum Laude

LICENSES AND ELIGIBILITY
- PRC Registered Civil Engineer (Rating: 85.60%, PRC License No. 0154321)
- PRC Registered Master Plumber (Reg. No. 008921)
- Basic Occupational Safety and Health for SO2 (BOSH SO2) - DOLE-BWC Accredited (40 Hours, 2023)

TECHNICAL SKILLS
AutoCAD, Revit, STAAD.Pro, Structural Analysis, Quantity Surveying, Project Management, English, Tagalog
"""

    resume_2_blue_collar = """
ALEXANDER BAUTISTA
Calamba City, Laguna | 09171234567 | alex.bautista@gmail.com

WORK EXPERIENCE
Service Crew / Kitchen Staff
Jollibee Foods Corporation - Calamba Branch
January 2022 - Present
- Food preparation, counter service, inventory stocking, food safety

Housekeeping Attendant
Seda Hotel Nuvali - Santa Rosa, Laguna
June 2020 - December 2021
- Guest room cleaning, sanitation, linen maintenance

EDUCATION
Vocational / Technical Course in Hospitality Services
TESDA Calamba Training Center, 2020
High School Graduate - Calamba National High School, 2019

CERTIFICATIONS & LICENSES
- TESDA Food and Beverage Services NC II & Bread and Pastry Production NC II (Issued: June 2022)
- Housekeeping NC II - TESDA (Cert No. 22040102001, Issued: 2021)
- LTO Professional Driver's License (Restriction 1, 2, 3 / DL Code A, B) - Valid until 2028
- Standard First Aid and Basic Life Support (BLS) - Philippine Red Cross (24 Hours, 2023)

SKILLS
Customer Service, Food Preparation, Sanitation, Housekeeping, Cashiering, Safe Driving, Tagalog
"""

    resumes = [
        ("Candidate Profile 1: Civil Engineering & Construction Professional", resume_1_engineering),
        ("Candidate Profile 2: Blue-Collar & Service Worker (TESDA / Hospitality)", resume_2_blue_collar)
    ]

    for title, text in resumes:
        print(f"\nProcessing: {title}")
        extracted = extract_content(text)
        display_extracted_content(extracted)

