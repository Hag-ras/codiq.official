# Exams

Admins: Dashboard → Exams. Upload a question script (`.txt`, see `backend/exams/sample-exam.txt`) or an exam file
(`.json`, see `backend/exams/sample-exam.json`). It becomes a draft. Check it, assign students (one by one or a whole
course), then publish. Marks appear on the exam page, on each student's admin profile, on the parent's child page and
for the student under Exams. "Release answers" shows students the correct answers.

## Question script

    Title: Chapter 3 exam
    Subject: Programming and AI
    Minutes: 60
    Violations: 5

    Q: Multiple choice question
    Lesson: 3-1
    A) one
    B) two
    C) three
    D) four
    Answer: B
    Hint: optional

    Q: Written question
    Model: the model answer
    Idea: key idea | another wording
    Idea: second idea | synonym
    Full: 2        (ideas needed for full marks; default all)
    Half: 1        (ideas needed for half marks)
    Marks: 1

A `Questions.gs` from a Google Apps Script exam (`const MCQ` / `const COMP`, or `var EXAM`) can be uploaded too. Set
its title, subject and time on the exam page afterwards.

The file is only read, never executed. Word and PDF files are not accepted.

## Marking
Multiple choice is exact. Written answers score 1, 0.5 or 0 (times the question's marks) by matching key ideas and
their listed wordings. No AI service is used. It can be wrong both ways: a good answer in unlisted words loses marks,
and a string of key words can earn them. Read written answers and use "Change mark".

## Google Apps Script version
Optional and separate: see `apps-script-exam/README.md`. Download `Questions.gs` from the admin exam page. Its marks
do not reach student profiles.

## Anti-cheating
Enforced by the server (a student cannot get round these from the browser):
- Correct answers, model answers and grading rules are never sent to the exam page.
- The timer is set by the server; refreshing or changing the device clock does not move it. Late answers are ignored.
- One attempt per student (database rule). Only an admin can reset it.
- Only assigned students can open a published exam.
- Question order and option order differ per student.
- Only one tab or device can save at a time; opening the exam elsewhere counts as a violation.

Done by the browser (deter and record; a technical student can defeat them):
- Full screen; copy, cut, paste, right click and print blocked.
- Tab switching, lost focus, leaving full screen and some screenshot shortcuts are logged; questions are hidden.
- Auto-submit after the violation limit. Alerts log with time, name, event and count (CSV download).
- Page reloads, missing full screen and silences over 90 seconds are noted without counting.

Cannot be stopped:
- A photo with a phone, a second device, books or notes, or another person in the room.
- System screenshot and screen recording tools (usually invisible to a web page).
- Full screen is not available on iPhone Safari and is limited on iPad.
- Developer tools, browser extensions or a modified browser can block the violation reports.
- Split screen, floating windows and virtual machines may not trigger any event.
- Sharing questions with classmates who sit the exam later (use the opening and closing times).
- Hints are part of the page, so they can be read there without pressing the button.

A violation is a reason to look, not proof of cheating: notifications and calls also cause them.
