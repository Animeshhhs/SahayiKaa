# What the agent does in each situation

Learned from the U-WIN tutorial and a screen recording. These are fixed rules in
[`backend/app/playbook.py`](../backend/app/playbook.py), not AI guesses, and each one has a
test in `backend/tests/test_playbook.py`.

**How it works:** look at the page → compare it with the card → do **one** step → look again.

The AI reads the card and understands the chat. These rules decide what happens on U-WIN.

## Who does what

| The agent | Only the ANM |
| --- | --- |
| Search, open, fill boxes, tick doses, press Skip OTP, tick "OTP not received" and press Continue | Submit, Verify & Continue, Save & Continue, Vaccinate Member, Reject, Undo, End Session |
| Read the saved record back, and fill the mother's Aadhaar number from the card | Any other photo ID, the U-WIN password, and the OTP itself |

The agent has no action for the second column, so it cannot do it even by mistake.

## Before starting

| What if… | The agent… |
| --- | --- |
| It is the real U-WIN | Stops, unless `LIVE_UWIN=true`. Then it does everything except registering a family and the village questions, which were never seen there. How its pages are built is in [real-uwin.md](real-uwin.md) |
| She is signed out | Waits. She signs in herself |
| The page is loading | Waits |
| U-WIN shows an error, or the page is unknown | Stops and says why |
| It tried the same thing twice and nothing changed | Stops |
| It cannot read the session date | Stops, because old doses could be saved as this session's |
| No session is open, or no slots are left | Stops |
| The mobile number is not 10 digits | Asks |
| The birth date or the doses are missing | Asks |
| A dose is dated before birth or after the session | Asks |
| Dose dates are not in order | Asks |
| It is a pregnant woman | Leaves it to her. The Td screens are not known yet |

## Finding the child

| What if… | The agent… |
| --- | --- |
| The card has an Aadhaar number | Searches by Aadhaar first |
| An Aadhaar search shows a child whose name is only like the card's | Says both names and asks "Is this the child on the card?" |
| An Aadhaar search does not show the child | Searches again by mobile number |
| U-WIN has a different mobile number for the parent, or the card has none | Shows U-WIN's number and asks which to search |
| The card has no Aadhaar number, or Aadhaar finds nobody | Searches by mobile number |
| Exactly one child has the card's name, or the same first name | Says who was found and goes on without a tap. The birth date is checked later, on the vaccines page |
| That child has another birth date | Stops and ticks nothing. After the ANM closes the record and presses Continue, it shows the children and asks her to choose |
| Several have that name, or the spelling is different | Shows them and asks |
| The card's name has other capital letters or extra spaces than U-WIN | The same name |
| The ANM registered the child with a last name that is not on the card | Finds the child in the session by phone and first name, and goes on. If she had said "none of these children" before, she opens the right child herself |
| The card has only a first name, and U-WIN has first and last name (or the other way round) | The same child. Goes on |
| The chosen name is different from the card | Asks again, because twins share a birth date |
| The baby has no name on the card | Looks for "Baby of" and the mother's name, and always asks |
| Two rows look exactly the same | She opens the right one herself |
| Nobody is found | Shows "❌ Mother, ❌ Child" and the plan: the mother first, then the child. Starts when the ANM says yes, or tries another number |
| Only the mother is found | Shows "✅ Mother, ❌ Child" and says it will register only the child |
| None of the children found is the right one | Shows the same plan |
| Aadhaar found the mother, but with another phone number | Looks for the child on her number too, before registering anyone |
| The child is already in this session | Continues from there and does not add them again |
| The child is already Vaccinated or Rejected in this session | Stops |

## Registering a new child

| What if… | The agent… |
| --- | --- |
| Neither the child nor the mother is found, by Aadhaar or by phone | Registers the mother first, as Citizen/Guardian |
| The mother's details are needed | Takes her name, phone and Aadhaar number from the card and asks for her birth year. The card's birth date is the child's |
| The card has no Aadhaar number | The ANM chooses the photo ID and types its number |
| Aadhaar found the mother with another phone number | Never registers her again |
| The mother was just registered, or it is certain who she is | Selects her as guardian without asking |
| It is not certain which adult is the guardian | Asks |
| The ANM may lose track | Shows "Step 1 of 3: Mother", then Child, then Vaccines |
| The guardian is not the mother and is not registered | She registers that person herself |
| The guardian list also shows babies | Offers only adults |
| U-WIN sets the birth date to 1 January | Writes the real date |
| Gender or name is not known | Asks. It never guesses |
| PVTG must be chosen | Always chooses No and tells her. If she changes it to Yes, it stays Yes |
| Birth weight and father's name | Never fills them, because U-WIN does not need them |
| 10 people already use the number | Stops |
| The child is already registered on this number | Stops, so there is no duplicate |

## Verification

| What if… | The agent… |
| --- | --- |
| U-WIN asks for the OTP | Presses Skip OTP |
| The "OTP not received" box appears | Ticks it (the user's decision, 1 January 2027), and tells her so before she presses Verify & Continue. If she unticks it because the OTP came, it stays unticked |
| It asks how to authenticate | Chooses Year Of Birth and fills the child's year |
| It asks for an Hb test (date and value) or about counselling | Leaves them empty and asks nothing, because they are not mandatory |

## Entering doses

| What if… | The agent… |
| --- | --- |
| The open record has another name or birth date | Stops before filling anything |
| It cannot read whose record is open | Stops |
| The session is not on today's date | Goes only by the session's date. A dose with that date belongs to the session, and earlier ones are older doses |
| The card has older doses and this session's doses | Enters the older ones first, under Previous |
| An older dose has no date | Ticks it and leaves the date empty |
| An older dose on the card is not in U-WIN | Adds it under Previous, with the date on the card |
| U-WIN already has a dose | Skips it |
| A whole vaccine is greyed out | All its doses were given. Skips it and goes on. At the end it says which dates it could not check |
| Only one dose inside a vaccine is greyed out | It has no date, so it is **not** saved. Asks to leave it out, and goes on with the others |
| The calendar does not allow the card's date | Stops and says which date |
| U-WIN has a different date for a dose | Shows both dates and asks. After her yes it keeps U-WIN's date and goes on. It never changes a saved date |
| The ANM writes an order in the middle of a card, such as "add mr1, je and vitamin A" | The AI finds out what she means, code checks each dose with U-WIN, and she confirms. Only then the card is changed |
| The card has a short year, such as 14/06/26 | Puts 20 in front: 14/06/2026 |
| The card has OPV-2 but not OPV-1 | Asks |
| U-WIN says a dose is "Upcoming" | Asks whether to leave it out |
| Every eligible dose is on the card | Ticks "Select all doses for which eligible" and asks her to check and press Save & Continue |
| U-WIN shows an eligible dose that is not on the card | Asks once if it was given in this session. After yes it goes on the card and everything is ticked together. After no, only the card's doses are ticked |
| She pressed a button before the assistant did | Sees that the page has changed, and looks again |
| An extra dose is ticked | Stops |
| Village and ASHA are asked | Asks if the child is from another village, then fills or tags |
| Every dose is already saved | Says so and enters nothing |

An older dose without a date must be confirmed by the ANM while she checks the card.
Otherwise it could be a dose given in this session.

## Checking and finishing

| What if… | The agent… |
| --- | --- |
| The review page matches the card | Asks her to press the button |
| The review page does not match | Tells her not to press it |
| The success page matches the card | Says "Saved and checked" |
| The success page does not match | Asks her to press Undo |
| She pressed Undo | Reads what is left and fills only what is missing |
| She left a dose out | Names it in the final message |
