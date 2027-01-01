# How the real U-WIN pages are built

Learned by watching an ANM do one full entry on 31 December 2026 (U-WIN version 60), with a
recorder that keeps no names, numbers or dates. Nothing here is about the patient.
The rules themselves are in [situations.md](situations.md). This page is only for finding the parts.

The assistant uses these parts in `extension/src/real.ts`. A made-up copy of the pages, for testing,
is `extension/e2e/real-site.js`.

**Not seen yet:** the On-Site Registration form, the village and ASHA questions, counselling, the
review page for older doses, a finished older-dose entry, Undo, and any error message.

## The steps, in order

| # | The ANM did | What the page did |
| --- | --- | --- |
| 1 | Search By → Aadhaar Card, typed the number, Search | The four tabs became one tab, Allocate, with everyone on that Aadhaar |
| 2 | Pressed the Add Member icon in the child's row | A pop-up: Confirm Mobile Number |
| 3 | Typed the number again, Continue | A short message "Beneficiary … To Session". The search closed **by itself**, and Scheduled went up by one |
| 4 | Pressed the child's row under Scheduled | A side panel opened |
| 5 | Photo ID page: Continue | The ID type and number were already filled, and the number is locked |
| 6 | Member Details: skip OTP | A tick box appeared below |
| 7 | Ticked "did not receive the One Time Password (OTP)" | Select Authentication Type appeared |
| 8 | Chose Year Of Birth (3rd of 3), typed the year, Verify & Continue | "Member Verified Successfully" |
| 9 | Continue | Member Vaccination opened on Current Vaccination |
| 10 | Previous Vaccination: ticked vaccines and opened the calendar, then unticked them all | See below. Nothing was saved here |
| 11 | Current Vaccination: chose the doses, Save & Continue | Review VACCINATION DETAILS |
| 12 | Vaccinate Member | "Member Vaccinated Successfully" and Vaccinated went up by one |
| 13 | Closed the panel with the ✕ icon | Back to the session |

**After adding someone**, the Scheduled count goes up but its list stays empty. It loads only when
another tab is opened first, so the assistant does that.

## Where things are

Everything from step 4 is one `mat-dialog-container` with `app-recipient-verify-vaccinate-stepper`.
Its steps are `mat-horizontal-stepper-content`. The closed ones have the class
`mat-horizontal-stepper-content-inactive`. The open one holds one of these:

| Page | Part |
| --- | --- |
| Photo ID | `app-add-recipient-identification` |
| Member Details | `app-add-recipient-personal-details` |
| Verified | `app-add-recipient-verified-success` |
| Vaccines | `app-select-multi-vaccination-uip` |
| Review | `app-vaccinate-member` |
| Success | `app-vaccinated-rejected-status` |

- **Session tabs**: `[role=tab]`. The count is written before the word, "3 Allocate".
- **Add Member**: one `ion-icon.custom-new-member` in the Action column. It is not a button.
- **Confirm Mobile Number**: `ion-alert`, `h2.alert-title`, `input.alert-input`, `button.alert-button`.
- **Short messages**: `mat-snack-bar-container`. They stay for about 5 seconds.
- **skip OTP**: `a`. The box in step 7 is a `mat-checkbox`, and its text is an `ion-text` in the label.
- **PVTG**: `mat-radio-group` in the same `ion-col` as its `ion-label`. "No" was already chosen.
- **Close**: `ion-icon.custom-close`.
- **Name on Verified**: `ion-label "Name"`, then `ion-text > strong`.
- **Name on Vaccines**: `ion-item h1 ion-text.fs-xl`. Below it: gender, age and birth date.

## Vaccines page

Both tabs show "Loading please wait.." first. Ticking before it is gone is not safe.

Each vaccine is an `ion-row` with a `mat-checkbox`, and its label is the vaccine's full name.
A vaccine that U-WIN does not allow is switched off. Ticking a vaccine with several doses opens a
box in the next `ion-row`:

| In the box | Previous tab | Current tab |
| --- | --- | --- |
| Dose already saved | `ion-item.completed`: `ion-label` dose, `ion-text` date | the same |
| Dose that can be chosen | `mat-checkbox` with the dose's name | `mat-radio-button`, with "Eligible" beside it |
| Dose that cannot be chosen | the same box, switched off | not seen well enough |

A grey **vaccine** is finished (all doses given). A grey **dose** inside an open vaccine is not given:
Vit A-2 to Vit A-9 were grey while Vit A-1 was still free.


- **Previous, a vaccine with one dose** (such as OPV-0): a "Dose Date" row opens below it, with
  `input.mat-datepicker-input` and a calendar button. Later months cannot be chosen.
  The assistant chooses the date in the calendar and never types it, because 05/03 could mean
  5 March or 3 May. The ANM opened the calendar and its parts match the code, but no date was
  chosen, because this child needed no older dose. So choosing a day is **not proven** there yet.
- **How to tick an eligible dose** (Current): tick the vaccine, and then the dose in the box below it.
  Only then press Save & Continue. The ANM showed this with MR-1, JE-1 and Vit A-1 up to
  "Vaccinated Successfully".
- **How to add an older dose** (Previous): tick the vaccine, tick its dose, and a date box opens beside
  the dose. It is read-only, so the date must be chosen in the calendar. The arrows change the
  month, and the month's name opens a list of years. Months before the first possible date and days
  that are not allowed are switched off.
- **Changing the tab clears all ticks.** So older doses are ticked, saved and finished first, and
  this session's doses after that. They cannot be saved together.
- **Unticking a vaccine** closes its box again.
- **"Select all doses for which eligible"** ticked every eligible dose at once. The assistant
  uses it only when every eligible dose is on the card, or the ANM said that all were given.

## Review and success

- **Review**: one `ion-grid` for each vaccine, inside `ion-accordion.accordion-expanded ion-list`.
  Small text `ion-text.fs-md` is the label (Vaccine Name, Dose, Date of vaccination) and
  `ion-text.fs-lg` is its value.
- **Success**: the labels are `ion-text.fs-sm` and the values `ion-text.fs-md`. All vaccine names
  come first, and then every "Vaccine Dose" with its "Date of vaccination".
