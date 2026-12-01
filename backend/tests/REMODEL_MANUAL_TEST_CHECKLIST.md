# Mariwasa Recruitment Full-Process Remodel — Manual End-to-End Test Checklist

> Branch: `remodel/full-recruitment-process`
> Pre-remodel DB backup: `backups/pre_remodel_20261129_194034.dump`

---

## 0. Admin AI Service Check & Gate Configuration
1. Sign in as **Admin** and open **System Config** (`/admin/system-config`).
2. Under **AI Service Check (Gemini)**, click **Run AI Service Check**.
   - **Expected:** Green pass banner showing `API Key Present: Yes`, active model (`gemini-3.5-flash-lite`), `Model Valid: Yes`, latency in ms, and **zero secrets/API keys**.
3. Under **Application Eligibility Gate Defaults**, confirm default threshold is `80%` and max re-checks is `2`.
4. Confirm **Not-Eligible Application Attempts (Audit Log)** renders cleanly.

---

## 1. Specific Job — Apply WITH Resume (Optional Auto-Fill + Modal Reminders)
1. Sign in as a **Candidate** and navigate to **Open Positions** (`/candidate/findjobs`).
2. Click **Apply Now** on an **Active** job (routes to `/candidate/apply/[jobId]`).
3. **Modal Reminder #1 (`before_upload`):**
   - Test **Next / Back**, clickable pagination dots, **Tab / Shift+Tab** focus trap, **Esc** close, and reopening from the **Tips** icon button.
   - Check the AI-processing consent checkbox and complete the guide.
4. **Step 1 (Personal & Contact):**
   - Upload a clean PDF/DOCX resume.
   - **Expected:** Loading skeleton appears -> auto-filled fields display the green `"Filled from your resume"` badge -> uncertain/missing fields are left blank and highlighted in amber -> Login Account Email remains read-only and unchanged.
   - Edit a field manually (e.g., phone number) and upload a resume again -> **Expected:** System prompts *"Keep what I typed"* vs *"Replace from resume"* and never silently overwrites typed values.
5. Navigate through **Steps 2–7** (Education, Work Experience, Skills, Certifications/Trainings, Languages & Availability, Documents):
   - Add/remove entries; verify **Back** never loses entered data and `"Draft saved"` appears automatically.
6. **Step 8 (Review & Confirm):**
   - Verify all 7 sections display with working **Edit** links, check `"These details are correct."`, and click **Continue to Follow-Up Questions**.
7. **Modal Reminder #2 (`before_followups`):**
   - Verify honesty reminder appears (`"No"` is okay; answers may be discussed in the interview).
8. **Follow-Up Questions & Eligibility Check:**
   - Answer grouped questions (Yes / Some experience / No + details); note `"Possible match"` badge for related profile terms.
   - Click **Check Eligibility** -> **Expected:** Qualified applicant (`>= 80%`) is allowed to proceed with **zero percentages, scores, or weights shown anywhere**.
9. **Modal Reminder #3 (`before_submit`) & Submission:**
   - Click **Submit Application**, confirm honesty modal -> **Expected:** Application created, redirected to success screen with **Track My Application** link (no match `%`).

---

## 2. Specific Job — Apply WITHOUT Resume (Manual Entry)
1. On `/candidate/apply/[jobId]`, skip uploading a resume entirely (leave AI consent unchecked).
2. Manually fill Steps 1–8 and submit.
   - **Expected:** Complete flow works identically without any resume file or AI extraction dependency.

---

## 3. Specific Job — Under 80% Blocked, Re-Check Limit & Server Bypass Guard
1. Apply to a job with a profile that does **not** meet the main requirements (deterministic score `< 80%`).
2. Answer follow-up questions honestly as `"No"` and click **Check Eligibility**.
   - **Expected:**
     - Submission is **blocked** (no Submit button).
     - Exact neutral message appears: *"Based on the details and answers provided, your profile does not meet the main requirements for this position at this time. You can review your answers or look at other open positions."*
     - Plain-language **Areas needing attention** are listed — **ZERO percentages, scores, or weights**.
     - Does **not** count toward the 3-active-application limit and does **not** create an HR candidate card.
3. Click **Review & Re-check (2 left)**:
   - **Expected:** Honesty reminder modal repeats. Exhausting both re-checks removes the re-check button and leaves links to other open positions.
4. Check **Admin -> System Config -> Not-Eligible Application Attempts**:
   - **Expected:** Attempts are logged with date, attempt #, internal score (Admin-only), and criterion reasons.
5. **Server Enforcement Test (DevTools / curl):**
   - Attempt `POST /api/applications` directly without `eligibility_evaluation_id` / `eligibility_inputs_hash`, or with modified form fields after passing -> **Expected:** HTTP `400` rejection.

---

## 4. General Application Path — Good Fit vs. Poor Fit
1. Open **Find Matching Jobs** (`/candidate/general-apply`).
2. **Good Fit Profile:** Confirm Step 8 -> **Expected:** Lists ONLY **Active** jobs passing the threshold ordered by fit, each with 1–2 plain-language reasons, **Save for later** button, and **ZERO percentages**.
3. Click **Choose & Continue** on a recommended job -> **Expected:** Lands on `/candidate/apply/[jobId]?stage=followups` directly at Follow-Up Questions with profile already populated (no second upload).
4. **Poor Fit Profile:** Edit profile so no open position passes threshold -> **Expected:** Exact respectful message (*"We couldn't find an open position that matches your profile right now. You can check again when new positions are posted."*) and working **Notify me of new openings** toggle.

---

## 5. Full Recruitment Pipeline — Assessment, Final Interview, Decision & Job Offer
1. **HR Creates Job with Assessment:**
   - Sign in as **Admin/HR** -> **Job Postings** -> Create/Edit a Draft job with `Require job-specific assessment` checked.
   - Attempt to set the job **Active** before approving assessment -> **Expected:** Blocked with error requiring HR review & approval.
   - Open Edit Job -> click **Generate Assessment** -> verify ~10 plain-language MCQ + short scenario questions drafted -> edit/reorder/preview (preview hides keys!) -> click **Approve Assessment** -> set job **Active** (succeeds!).
2. **Screening -> Initial Interview -> Passed:**
   - Candidate applies and submits -> HR views candidate (HR **still sees full match score & breakdown**), shortlists, schedules **Initial Interview** (onsite or online with meeting link validation), marks **Passed Initial Interview**.
   - **Expected:** Tracker advances to stage 4 Done (NOT read-only; no `"HR will contact you outside the system"`).
3. **Job-Specific Assessment:**
   - HR clicks **Send Assessment** (or auto-sent if enabled).
   - Candidate opens **My Applications** -> clicks **Take Assessment** (`/candidate/assessment/[applicationId]`) -> inspect network response of `GET /assessments/applications/{id}/take` to verify **zero `correct_option_index`, `sample_answer`, or `rubric`**.
   - Confirm honesty checkbox -> Start -> verify live timer, one question per page, autosave -> Submit -> verify second attempt is blocked.
   - HR opens Candidate Details -> reviews submitted answers, MCQ auto-score, and Gemini's suggested score + rationale for open answers -> adjusts/confirms scores -> clicks **Confirm Scores** (no automatic rejection).
4. **Final Interview:**
   - HR clicks **Schedule Final Interview** -> verify onsite/online + meeting link validation -> schedule -> verify calendar event & candidate tracker stage 6 (**Final Interview**) updates.
5. **HR Decision & Job Offer:**
   - HR records decision **Selected** with optional note and message -> **Formal Job Offer** form unlocks -> enter position, salary, start date, expiry date, notes, optional PDF attachment -> click **Send Job Offer**.
   - Candidate opens **My Applications** -> reviews **Formal Job Offer** card -> clicks **Accept Offer** (or **Decline Offer** on another test app).
   - **Expected:** Status becomes **Offer Accepted**, 8-stage tracker completes stage 8 (**Offer: Accepted**), and displays *"Contract signing and onboarding will be coordinated directly with HR outside the system."*
6. **Not Selected & Withdrawn Checks:**
   - Marking another candidate **Not Selected** keeps their feedback view readable (without percentages) and frees an active slot.
   - Withdrawing an active application cancels upcoming interviews, shows the read-only withdrawal banner, and frees an active slot immediately.
7. **Responsive Viewport Check:**
   - Verify application wizard, reminder modals, assessment page, and 8-stage tracker at **768 px, 820 px, 1024 px, and 1180 px** widths.
