# Practice U-WIN site

A copy of the U-WIN vaccination steps with made-up patients, for building and testing the
Chrome extension safely. It is not connected to the real U-WIN, sends no OTP and sends no
data anywhere. Entries stay in your browser until you press **Reset practice data**.

## Run it

It starts with the main app at http://localhost:8000/mock-uwin/. To change its code, run
`npm install` and `npm run dev` here, then open http://localhost:5174/mock-uwin/.
Run its tests with `npm test`.

## Practice patients

| Search by mobile | Who | What to practise |
| --- | --- | --- |
| 5550010001 | Puja Kumari, born 12/08/2025 | 9-month doses were given but never entered |
| 5550010002 | Twins Rohan and Rohit Kumar | Same birthday, similar names, different doses |
| 5550010003 | Two girls called Anjali Kumari | Two families sharing one phone |
| 5550010004 | Baby of Kavita Devi | A newborn without a name |
| 5550010005 | Nisha Kumari | A pregnant woman (her vaccine screen is not built) |

These numbers cannot be real: Indian mobile numbers never start with 5, and Aadhaar
numbers never start with 1.

To practise registration, use a number that is not in the table, such as 5550010077, and a
made-up photo ID. Register the mother first, then the child.

## What is copied and what is assumed

**Copied from the screen recording and the YouTube tutorial:** the page order, wording,
search, adding to a session, On-Site Registration, verification with Skip OTP, village and
ASHA, both vaccination tabs, the review pages, the success page and undo.

**Where the two videos differ:** the tutorial asks for a village and ASHA, Hb and
counselling; the recording does not. Here, the village and ASHA are asked until a village is
saved, and Hb and counselling are asked for infants. The reason for the difference is a guess.

**Assumed, because it was not seen:** the exact ages and gaps that make a dose eligible, the
vaccines offered to a newborn, and most error messages.

**Not built, because the videos do not show it:** what happens after End Session, saving a
change with the pencil icon, and the pregnant woman's vaccines. Also not built:
pre-registration, Aadhaar eKYC, session history and the certificate download.

## Files

| File | What it does |
| --- | --- |
| `src/data.ts` | The made-up patients |
| `src/vaccines.ts` | Vaccine list and the state of each dose |
| `src/dates.ts` | Reading and showing dates |
| `src/App.tsx` | Keeps the data and shows the right page |
| `src/DashboardPage.tsx` | Choosing the session site |
| `src/SessionPage.tsx` | Search, adding a person, and the four tabs |
| `src/RegistrationPage.tsx` | On-Site Registration of the parent, then the child |
| `src/VerificationPanel.tsx` | Identification, details and Skip OTP |
| `src/VaccinationPanel.tsx` | Previous and current doses, review and saving |
| `src/SidePanel.tsx`, `src/ui.tsx` | Shared building blocks |
