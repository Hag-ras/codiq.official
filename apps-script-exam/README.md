# Codiq exam: Google Apps Script version

A protected exam page backed by a Google Form, a grades spreadsheet and an Alerts sheet.
This is separate from the exams inside codiq.academy: marks here do NOT appear on student profiles.

## Files
- `Code.gs`: setup, the web page's server side, one attempt, timer, alerts and grading
- `Questions.gs`: the exam (the copy here is DEMO content)
- `Exam.html`: the exam page

## Install (use a new Apps Script project for every exam, so earlier exams are never overwritten)
1. Open https://script.google.com and create a new project (a standalone script is fine).
2. Create `Code.gs`, `Questions.gs` and an HTML file named `Exam`, and paste the three files in.
   To use your own exam: in codiq.academy open Admin, Exams, your exam, and download **Questions.gs**.
3. Choose the function `setup`, press Run and allow access. The log shows the spreadsheet and form links.
4. Deploy, New deployment, Web app. Execute as: **Me**. Who has access: **Anyone**.
5. Test it yourself, then share ONLY the web app link. Never share the Google Form link.

After changing code or questions, use Deploy, Manage deployments, edit, New version.
Do not change questions after `setup` has run. For a different exam use a new project (or a new `EXAM.id`, then run `setup` again).

## Results
- **Grades**: name, MCQ score, written score, total. Answers are green (full marks), red (zero) or amber (part marks);
  hover a cell for the note with the correct answer or mark. To change a mark, edit the score cells by hand.
- **Alerts**: time, name, event, violation count. Events marked "(note)" do not count.
- **Attempts**: used by the script. To let a student retake, delete their row. To let them continue on another device
  with the same timer, clear only their `token` cell.
- The form keeps a copy of the answers. If someone fills in the form directly it is graded and flagged as unprotected.

## What the protection cannot stop
Phone photos, a second device, notes or help in the room; system screenshot and recording tools; full screen on iPhone,
and only partly on iPad; developer tools or extensions that block reports; split screen or virtual machines.
Hints are in the page whether or not the button is pressed. Students type only a name, so a student can start a second
attempt under a different spelling, or take a classmate's name. Check the Grades sheet for strangers and duplicates.
A violation is a reason to look, not proof of cheating.

## Limits
Apps Script runs about 30 requests at the same time for one owner. For larger groups, split them into sittings.

## Not tested on Google
The scripts were syntax checked and run against imitations of Google's services. Before real use, run `setup` and take
the exam once yourself, especially full screen (Google shows web apps inside a frame, which may refuse it).
