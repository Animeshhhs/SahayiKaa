# What the agent does in each situation

Learned from the U-WIN tutorial and a screen recording. These are fixed rules in
[`backend/app/playbook.py`](../backend/app/playbook.py), not AI guesses, and each one has a
test in `backend/tests/test_playbook.py`.

**How it works:** look at the page → compare it with the card → do **one** step → look again.

The AI reads the card and understands the chat. These rules decide what happens on U-WIN.

## Who does what

| The agent | Only the ANM |
| --- | --- |
| Search, open, fill boxes, tick doses, press Skip OTP and Continue | Submit, Verify & Continue, Save & Continue, Vaccinate Member, Reject, Undo, End Session |
| Read the saved record back, and fill the mother's Aadhaar number from the card | Any other photo ID, U-WIN password, and the "OTP not received" box |

The agent has no action for the second column, so it cannot do it even by mistake.

## Before starting

| What if… | The agent… |
| --- | --- |
| It is the real U-WIN | Stops. Only the practice site is allowed |
| She is signed out | Waits. She signs in herself |
| The page is loading | Waits |
| U-WIN shows an error, or the page is unknown | Stops and says why |
| It tried the same thing twice and nothing changed | Stops |
| It cannot read the session date | Stops, because old doses could be saved as today's |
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
| An Aadhaar search shows only the parent | Searches again by mobile number |
| U-WIN has a different mobile number for the parent, or the card has none | Shows U-WIN's number and asks which to search |
| The card has no Aadhaar number, or Aadhaar finds nobody | Searches by mobile number |
| One child looks right | Still asks "Is this the child?" |
| Several look right (twins, spelling, shared phone) | Shows them all and asks |
| The chosen name is different from the card | Asks again, because twins share a birth date |
| The baby has no name on the card | Looks for "Baby of" and the mother's name |
| Two rows look exactly the same | She opens the right one herself |
| Nobody is found | Shows "❌ Mother, ❌ Child" and the plan: the mother first, then the child. Starts when the ANM says yes, or tries another number |
| Only the mother is found | Shows "✅ Mother, ❌ Child" and says it will register only the child |
| None of the children found is the right one | Shows the same plan |
| Aadhaar found the mother, but with another phone number | Looks for the child on her number too, before registering anyone |
| The child is already in today's session | Continues from there and does not add them again |
| The child is already Vaccinated or Rejected today | Stops |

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
| Gender, name or PVTG is not known | Asks, and explains what PVTG means. It never guesses |
| Birth weight or father's name is not known | Leaves it empty |
| 10 people already use the number | Stops |
| The child is already registered on this number | Stops, so there is no duplicate |

## Verification

| What if… | The agent… |
| --- | --- |
| U-WIN asks for the OTP | Presses Skip OTP |
| The "OTP not received" box appears | Waits. Only she can tick it, and only if it is true |
| It asks how to authenticate | Chooses Year Of Birth and fills the child's year |
| It asks about counselling | Asks her |
| It asks for an Hb test | Leaves it empty |

## Entering doses

| What if… | The agent… |
| --- | --- |
| The open record has another name or birth date | Stops before filling anything |
| It cannot read whose record is open | Stops |
| The card has older doses and today's doses | Enters the older ones first, under Previous |
| An older dose has no date | Ticks it and leaves the date empty |
| U-WIN already has a dose | Skips it |
| U-WIN has a different date for a dose | Stops. It never changes a saved date |
| The card has OPV-2 but not OPV-1 | Asks |
| U-WIN says a dose is "Upcoming" | Asks whether to leave it out |
| A dose is due but not on the card | Leaves it unticked and tells her |
| "Select all doses for which eligible" is offered | Never uses it, because due does not mean given |
| An extra dose is ticked | Stops |
| Village and ASHA are asked | Asks if the child is from another village, then fills or tags |
| Every dose is already saved | Says so and enters nothing |

An older dose without a date must be confirmed by the ANM while she checks the card.
Otherwise it could be a dose given today.

## Checking and finishing

| What if… | The agent… |
| --- | --- |
| The review page matches the card | Asks her to press the button |
| The review page does not match | Tells her not to press it |
| The success page matches the card | Says "Saved and checked" |
| The success page does not match | Asks her to press Undo |
| She pressed Undo | Reads what is left and fills only what is missing |
| She left a dose out | Names it in the final message |
