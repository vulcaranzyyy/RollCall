# The API

Everything here is built: the rules in `js/actions.js`, `js/actions-pic.js` and `js/actions-quarter.js`, the server around them in `server/`. Shapes of all requests: `js/shapes.js`. Tests: `test/server.test.mjs`.

Every request is `/functions/v1/app?action=...`. Reading is a GET, everything else a POST with JSON. The sign-in is a cookie that scripts cannot read. An error is `{ "error": "code" }`; `js/text.js` has the words for each code.

## Accounts and safety

| Action | Who | Body | Notes |
|---|---|---|---|
| `setup` | whoever has `SETUP_CODE` | `code`, `username`, `password` | Makes the first pengurus. Every code works once; a new code replaces that account |
| `login` | everybody | `username`, `password` | One error for a wrong name and a wrong password |
| `ask_account` | everybody | `display_name`, `group_code`, `password` | Asks for an account. An empty `group_code` is a romo, frater or pendamping. Nothing exists until a pengurus accepts, and the reply never says who is on the list |
| `answer_request` | supervisor | `id`, `accept`, `is_overseer` | Yes makes the account, a romo, frater or pendamping gets full access and only when `is_overseer` is true, no takes the request away. `participants` also sends the open `requests` |
| `register` | supervisor | `display_name`, `group_code`, `password` | Adds a child. A name on the list takes over that entry |
| `change_password` | signed in | `old_password`, `password` | Signs out every other phone of that account |
| `reset_password` | supervisor | `participant_id`, `password` | Children only. Signs the child out everywhere |
| `make_accounts` | supervisor | `people`: at most 10 of `name`, `password` and maybe `was` | Accounts for children and pengurus already on the list. Whoever has one keeps it; the password only changes when `was` is still the one in use. Names it does not know come back in `unknown` |
| `staff_account` | supervisor | `id` of the staff name, `password` | Makes the account of a pengurus or gives a new password |
| `my_code` | participant, pic | none | The signed QR text, good for two minutes |
| `read_code` | supervisor | `code` | Whose QR it is |

- **Passwords:** any 6 characters or more, for everybody. Stored with scrypt.
- **Limits:** 10 wrong passwords per phone and account in 15 minutes, 200 per address in 15 minutes and 1,000 a day. An account that strangers guessed at 100 times a day stays open for whoever has hardly guessed themself. 40 sign-ins per account a day, 10 phones per account. New accounts: 300 an hour per address, 500 a day.
- **One child, one Mass, one record.** `punch` refuses a second one (`already_done`) and a Mass of another time (`wrong_mass`). `resolve_punch` that cancels a record also takes back its star and thanks.
- **Photos** are links that only the child, the PIC of the group and pengurus can open.
- **Live:** `/functions/v1/live` is a WebSocket that only says `changed`; the phone then asks for its own data.

## The PIC, the activity list and thanks

New role `pic`: a child who also looks after one group. A PIC may do everything a `participant` may, plus `my_group`, `scan_member` and `thank`, **all limited by the server to the PIC's own group**. Every coordinator action must refuse a PIC.

| Action | Who | Body or parameters | Reply |
|---|---|---|---|
| `set_pic` | supervisor | `participant_id`, `is_pic` | `ok`. One PIC per group: a new one replaces the old one. Needs an account and a group. Changing the child's group ends it. |
| `my_group` | pic | none | `members`: `id`, `display_name`, `profile_photo`, `count`, `last_day`, `is_here`, `can_thank`. `duty` and `practice`: the next ones. `scan`: the Mass or practice that can be scanned now, with `expected` (ids), or `null`. `history`: about one quarter, newest first: `day`, `time`, `site`, `name`, `expected`, `here` (ids) |
| `scan_member` | pic | `code`: the scanned text, never a child id | `record` (`id`, `participant_id`), `is_new`. Marks one child of the own group as here |
| `thank` | pic | `participant_id` | `ok`. One thank you per finished duty, never to oneself |
| `see_thanks` | participant, pic | none | `ok` |
| `my_service_rewards` | participant, pic | none | as before, plus `group_points` (total of the group) and `thanks_from` (names, not seen yet) |
| `service_stats` | supervisor | `since` (day or empty) | `items`: `participant_id`, `count`, `last_day`, most duties first |
| `import_participants` | supervisor | `participants`: `display_name`, `group_code`, sometimes `level`; `families`: lists of names; `staff`: `name`, `group_code` | `added`, `moved`, `families`, `unknown` (names in `families` that nobody has). Known names only change group and level |
| `remove_participant` | supervisor | `participant_id` | `ok`. Removes the child with attendance, stars and thanks |
| `special_masses` | supervisor | none | `items`: `id`, `name`, `day`, `time`, `site`, `participant_ids` |
| `save_special_masses` | supervisor | `name`, `days`, `masses` and `off` (`day`, `time`, `site`) | `items`: all Misa besar. With `off`, only those are taken out and any other Mass stays; `mass_replaced` when it would push out a usual Mass that has attendance. Without `off`: Makes `masses` the full list for that name on those days: adds new ones, keeps known ones with their petugas, removes the rest. One with petugas or attendance is never removed here. Refuse a new one in the past, an unknown church, and one that another Misa besar already has at that day, time and church |
| `mass_plans` | supervisor | `day` as a parameter, or none for today and later | `items` of `{ key, ids }`: who said beforehand that they will serve. It says nothing about who came |
| `save_plan` | supervisor | `day`, `mass_session`, `add`, `remove` (lists of children) | `plan`. Ticks who will serve at a usual Mass. Only the change is sent |
| `save_special_mass` | supervisor | `id`, `add`, `remove` (lists of children) | `mass`. Changes the petugas of one Mass. Only the change is sent, so two pengurus can choose at the same time |
| `set_level` | supervisor | `participant_id`, `level`: `senior`, `pmb` or empty | `ok` |
| `remove_special_mass` | supervisor | `id` | `ok`. Refuse it once somebody is marked as here |

**Senior, PMB and kakak adik are for pengurus only.** Only `participants` and `set_families` may send `level` or `family`. `me`, `login`, `register`, `my_group` and every other reply to a child or PIC must leave it out.

## Kelompok per quarter, Mass schedule and pengurus on guard

The phone calculates (`js/maker.js`), the server only checks and stores. The rules are in `js/actions-quarter.js`. Every action is for a supervisor only.

| Action | Body | Reply |
|---|---|---|
| `quarter_plan` | none | `terms` (saved quarters that have not started), `staff`, `duty`, `absences` |
| `save_groups` | `from`, `to`, `members` (`participant_id`, `group_code`), `pics` (ids) | `terms`. One quarter per `from`; saving again replaces it, but with `is_new` true a quarter that exists is `changed_elsewhere` |
| `move_in_term` | `from`, `members` (only the children who move), `pic` (optional, one child) | `terms`. Changes a saved quarter; `changed_elsewhere` when it is gone |
| `save_mass_group_assignments` | `assignments` (`day`, `mass_session`, `group_code`, optional `before`) | `ok`. Many at once, all or nothing. When `before` is no longer the letter: `changed_elsewhere` |
| `save_duty` | `duty` (`"day|mass_session"` to two staff ids, empty when nobody), `absences` (Saturday to staff ids) | `ok`. Only the sent keys change |
| `save_staff` | `id` (empty for a new one), `name`, `group_code`, `is_overseer` | `staff`. One pengurus per kelompok: a new one takes over. An overseer (orang tua pendamping) has full access and is never on the jaga schedule. A known name is `staff_exists` |
| `remove_staff` | `id` | `ok`. Also empties their places in `duty` |
| `set_families` | `families`: lists of child ids | `families` (`participant_id`, `family`). One list is one family; a list of one means "asked, no kakak adik" |

**On the first day of a quarter** the server gives every child in that term their new `group_code`, makes `pics` with an account PIC, turns the other PICs back into participants, and drops the term (`startTerms()`).
`staff` is the list of names for the guard schedule. `staff_account` gives a name an account.

**A PIC scans, and nothing more.** The server works out the Mass itself (`scanNow()` in `js/team.js`): one of the PIC's own group, today, at most two hours from its start. It refuses an old or unsigned code (`qr_old`, `qr_unknown`), a child of another group (`scan_other_group`), a child who is not petugas of that Misa besar (`scan_not_listed`), any other time (`scan_closed`) and the PIC's own code (`scan_self`), because every mark is worth a star. Scanning twice changes nothing. Store who marked it (`marked_by`). Correcting, signing out and marking without a QR stay with the pengurus.
`history` starts at the first day of the running kelompok (`groups_since`), so new members are never shown as absent from Masses before their time.

**Misa besar and practice.** `punch` must accept the id of a Misa besar and `sat_1830_latihan` as `mass_session`. Practice is attendance only: it never counts as a duty, so no star, no place in `service_stats`, no thank you. `my_next_duty` looks at the group's rota and at Misa besar with this child's name, whichever comes first, and also sends `time`, `site` and `name` (empty for a usual Mass). `my_group` sends the group's next `duty` in the same shape. The old id `weekday_1830_yakobus` was never a real Mass; keep it only so old rows can be read.

`participants` must also send children without an account, with an empty `username`, and the `role` of each child.

Every other action, session id and field name is unchanged.
