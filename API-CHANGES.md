# What the server needs before this goes live

The `functions/` folder is not in this repository, so none of this was checked against the real server.

1. **New: `GET my_next_duty`** for a signed-in child. Reply: `{ "duty": { "day": "2027-01-03", "mass_session": "<session id>" }, "practice": "2027-01-02" }`; `duty` can be `null`, `practice` can be empty. Use `nextDuty()` and `nextPractice()` in `js/schedule.js` with the saved group edits, and `groupOn()` in `js/maker.js` for the child's kelompok on each day. Until it exists, the child simply does not see a next duty.
2. **Security: `register` always makes a `participant`.** Ignore or refuse any other `role` in the body. Only `set_pic` makes a PIC, and only the database owner makes a supervisor.
3. **`register` is open again: children make their own account** (Buat akun). Body: `{ "username", "password", "display_name", "group_code" }`, reply `{ "token", "user" }`. If the group has exactly one child without an account whose name holds every typed word, that child's row gets the account (`matchRoster()` in `js/people.js`); with two or more matches answer `name_not_unique`. Without a match a new child is made. Limit the number of new accounts per address, because the page is public.
4. **Limit wrong passwords** per account and per address. The new passwords are easy for a child (`pisang` + 4 digits), so guessing must be slow.
5. **New: `POST reset_password`**, coordinators only, for children's accounts only. Body: `{ "participant_id", "password" }`, reply `{ "ok": true }`. It should also sign the child out everywhere. The "Sandi baru" button needs it.
6. **The rota is the parish's printed list now**, no longer worked out by the computer. `js/schedule.js` holds January to March 2027 with 14 groups, A to N, so `save_mass_group_assignment` and `save_acolyte_group` must accept those letters. A month without a list is empty until a coordinator fills it in.

7. **`resolve_punch` must accept `punch_out` equal to `punch_in`.** "Salah, hapus" uses it to cancel a wrong tap. If the child already took a star for that row, the server should take it back; the sample does not.
8. **Do not send every profile photo with `participants`.** With about 250 children at up to 120 KB each, that reply could reach 30 MB. Send small thumbnails or photo links.
9. **QR check-in needs a signed code.** `js/qr.js` draws the child's id and the time, and the scanner refuses codes older than two minutes. That stops a forwarded screenshot, but not someone who builds their own code. The server should issue a short-lived signed code to the signed-in child and check it before `punch`. Until then the coordinator or PIC must look at the child.
10. **One finished record per child per Mass.** `punch` should refuse a second sign-in for the same child, day and Mass once the first one counts. The app stops this on screen, but two phones could still do it, and each record is worth a star.

## The PIC, the activity list and thanks

New role `pic`: a child who also looks after one group. A PIC may do everything a `participant` may, plus `my_group`, `scan_member` and `thank`, **all limited by the server to the PIC's own group**. Every coordinator action must refuse a PIC. The working example of each action is in `js/demo.js`.

| Action | Who | Body or parameters | Reply |
|---|---|---|---|
| `set_pic` | supervisor | `participant_id`, `is_pic` | `ok`. One PIC per group: a new one replaces the old one. Needs an account and a group. Changing the child's group ends it. |
| `my_group` | pic | none | `members`: `id`, `display_name`, `profile_photo`, `count`, `last_day`, `is_here`, `can_thank`. `duty` and `practice`: the next ones. `scan`: the Mass or practice that can be scanned now, with `expected` (ids), or `null`. `history`: about one quarter, newest first: `day`, `time`, `site`, `name`, `expected`, `here` (ids) |
| `scan_member` | pic | `code`: the scanned text, never a child id | `record`, `is_new`. Marks one child of the own group as here |
| `thank` | pic | `participant_id` | `ok`. One thank you per finished duty, never to oneself |
| `see_thanks` | participant, pic | none | `ok` |
| `my_service_rewards` | participant, pic | none | as before, plus `group_points` (total of the group) and `thanks_from` (names, not seen yet) |
| `service_stats` | supervisor | `since` (day or empty) | `items`: `participant_id`, `count`, `last_day`, most duties first |
| `import_participants` | supervisor | `participants`: `display_name`, `group_code`, sometimes `level`; `families`: lists of names; `staff`: `name`, `group_code` | `added`, `moved`, `families`, `unknown` (names in `families` that nobody has). Known names only change group and level |
| `remove_participant` | supervisor | `participant_id` | `ok`. Removes the child with attendance, stars and thanks |
| `special_masses` | supervisor | none | `items`: `id`, `name`, `day`, `time`, `site`, `participant_ids` |
| `save_special_masses` | supervisor | `name`, `days`, `masses` (`day`, `time`, `site`) | `items`: all Misa besar. Makes `masses` the full list for that name on those days: adds new ones, keeps known ones with their petugas, removes the rest. One with petugas or attendance is never removed here. Refuse a new one in the past, an unknown church, and one that another Misa besar already has at that day, time and church |
| `save_special_mass` | supervisor | `id`, `participant_ids` | `mass`. The petugas of one Mass |
| `set_level` | supervisor | `participant_id`, `level`: `senior`, `pmb` or empty | `ok` |
| `remove_special_mass` | supervisor | `id` | `ok`. Refuse it once somebody is marked as here |

**Senior, PMB and kakak adik are for pengurus only.** Only `participants` and `set_families` may send `level` or `family`. `me`, `login`, `register`, `my_group` and every other reply to a child or PIC must leave it out.

## Kelompok per quarter, Mass schedule and pengurus on guard

The phone calculates (`js/maker.js`), the server only checks and stores. The working example is `js/demo-quarter.js`. Every action is for a supervisor only.

| Action | Body | Reply |
|---|---|---|
| `quarter_plan` | none | `terms` (saved quarters that have not started), `staff`, `duty`, `absences` |
| `save_groups` | `from`, `to`, `members` (`participant_id`, `group_code`), `pics` (ids) | `terms`. One quarter per `from`; saving again replaces it |
| `save_mass_group_assignments` | `assignments` (`day`, `mass_session`, `group_code`) | `ok`. Many at once, all or nothing |
| `save_duty` | `duty` (`"day|mass_session"` to two staff ids, empty when nobody), `absences` (Saturday to staff ids) | `ok`. Only the sent keys change |
| `save_staff` | `id` (empty for a new one), `name`, `group_code` | `staff`. One pengurus per kelompok: a new one takes over. A known name is `staff_exists` |
| `remove_staff` | `id` | `ok`. Also empties their places in `duty` |
| `set_families` | `families`: lists of child ids | `families` (`participant_id`, `family`). One list is one family; a list of one means "asked, no kakak adik" |

**On the first day of a quarter** the server gives every child in that term their new `group_code`, makes `pics` with an account PIC, turns the other PICs back into participants, and drops the term (`startTerms()`).
`staff` is a list of names for the guard schedule, not accounts.

**A PIC scans, and nothing more.** The server works out the Mass itself (`scanNow()` in `js/team.js`): one of the PIC's own group, today, at most two hours from its start. It refuses an old or unsigned code (`qr_old`, `qr_unknown`), a child of another group (`scan_other_group`), a child who is not petugas of that Misa besar (`scan_not_listed`), any other time (`scan_closed`) and the PIC's own code (`scan_self`), because every mark is worth a star. Scanning twice changes nothing. Store who marked it (`marked_by`). Correcting, signing out and marking without a QR stay with the pengurus.
`history` starts at the first day of the running kelompok (`groups_since`), so new members are never shown as absent from Masses before their time.

**Misa besar and practice.** `punch` must accept the id of a Misa besar and `sat_1830_latihan` as `mass_session`. Practice is attendance only: it never counts as a duty, so no star, no place in `service_stats`, no thank you. `my_next_duty` looks at the group's rota and at Misa besar with this child's name, whichever comes first, and also sends `time`, `site` and `name` (empty for a usual Mass). `my_group` sends the group's next `duty` in the same shape. The old id `weekday_1830_yakobus` was never a real Mass; keep it only so old rows can be read.

`participants` must also send children without an account, with an empty `username`, and the `role` of each child.

Every other action, session id and field name is unchanged.
