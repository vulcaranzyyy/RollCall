# Reference map

"Code" means values ported from saved source. "Idea" means only the approach was used; the code here is new.

| Source | Taken | Kind |
|---|---|---|
| [Duolingo, 35 screens (Banani)](https://www.banani.co/references/apps/duolingo) | White page, one accent colour, one sentence and one picture per screen, one button at the bottom | Idea |
| [Mobbin, login screens](https://mobbin.com/explore/mobile/screens/login) (Blinkist, Insight Timer) | Logo or title, two fields, one button, "forgot password" under it | Idea |
| [ClassDojo attendance](https://help.classdojo.com/hc/en-us/articles/203969355-How-to-Take-Attendance) | Attendance by tapping a child's tile | Idea |
| Hanz's sign-up tabs (`cahaya.css`, commit 245d133) | Bottom menu: the line slides to the tab under the pointer and takes its label's width (380 ms), ripple from the press point (480 ms), same curve. The line moves with `transform` instead of `left` and `width` | Code |
| Kinetics, Confetti Burst (`~/design-library/_shared/sources/kinetics/effects.json`) | Burst and spring curve | Code |
| [NN/g, touch targets for children](https://www.nngroup.com/articles/children-ux-physical-development/) | Large targets | Rule |

## Parish material

| File | From |
|---|---|
| `img/logo-misdinar.png`, `img/crest.png`, `img/icon.png` | [Misdinar Santo Rafael blog](https://misdinarstrafael.weebly.com/), `logo-baru-1` |
| `img/rafael.svg` | The middle of the same logo, traced to a vector; lines unchanged |
| `img/pegangsaan.webp` | Same blog: sanctuary of Stasi Pegangsaan Dua |
| `img/yakobus.webp`, `img/altar.webp` | [yakobus.or.id](https://yakobus.or.id/) front page: statue of St Yakobus, church interior |
| `img/logo-paroki.webp` | [yakobus.or.id](https://yakobus.or.id/) |

Ask the parish and the misdinar committee before publishing. No photos of children are used.

## Why a child comes back

The aim is a child who wants to serve, not one who cannot put the phone down. So: no streaks, no points lost, no reminders that press, no public ranking.

| Finding | Source | In the app |
|---|---|---|
| Feeling able and feeling connected went together with volunteers staying (803 students) | [Self-determination, PMC8701654](https://pmc.ncbi.nlm.nih.gov/articles/PMC8701654) | Own stars, the group's total, "Kelompok H punya 12 bintang" |
| Thanks made helpers help again more often: 25 to 55 percent, 32 to 66 percent (adults and students) | [Grant and Gino 2010](https://read.qxmd.com/read/20515249/a-little-thanks-goes-a-long-way-explaining-why-gratitude-expressions-motivate-prosocial-behavior) | The PIC sends one thank you per duty |
| People speed up when a goal is near (adults, coffee cards) | [Kivetz and others 2006](https://business.columbia.edu/faculty/research/goal-gradient-hypothesis-resurrected-purchase-acceleration-illusionary-goal) | Empty stars show how few are missing. Goals 3, 6, 12, 24, 48 fit about two duties a month |
| "Being a helper" worked better than "helping" (149 children aged 3 to 6) | [Bryan, Master, Walton 2014](https://zendy.io/title/10.1111/cdev.12244) | Goals are names: Misdinar Rajin, Misdinar Setia |
| Promised prizes can lower interest, more so with children; praise did not | [Deci, Koestner, Ryan 1999](https://pubmed.ncbi.nlm.nih.gov/10589297/), debated since | No prizes to buy with stars |
| Low places on a ranking can discourage | [Team leaderboards, GaLA 2020](https://trepo.tuni.fi/bitstream/10024/130150/1/GaLA_Conf_2020_paper_leaderboard.pdf) | "Paling aktif" is for coordinators only |

None of these studies is about altar servers, and most are about adults. Watch the attendance for one quarter before believing it works.

## Look

One blue in two depths (`#0b3a78` ground, `#1668c7` buttons), white, ink, and gold `#ffc21a` for stars and their button only. Errors are red.
St. Rafael from the misdinar logo stands in the free space under the child's messages, so no line crosses a word or his face. The coordinator's header shows the church of the chosen Mass.
Font: Plus Jakarta Sans, SIL Open Font License (`fonts/OFL.txt`).
Motion is off with `prefers-reduced-motion`.

## Misa besar times

Dates come from the Easter calculation in `js/feasts.js`. Suggested times are what the parish had in 2026, as published by [HaiBunda](https://www.haibunda.com/trending/20260402155704-93-389101/28-jadwal-lengkap-misa-jumat-agung-2026-di-jakarta-cek-lengkapnya) (Pekan Suci, St Yakobus) and IDN Times ([Kamis Putih](https://www.idntimes.com/life/inspiration/jadwal-misa-paskah-2026-katedral-jakarta-00-98756-69wzg2), [Jumat Agung](https://www.idntimes.com/life/inspiration/jadwal-misa-jumat-agung-2026-di-seluruh-jakarta-00-98756-8pq5wn), [Malam Natal](https://www.idntimes.com/life/inspiration/jadwal-misa-malam-natal-2026-gereja-katolik-jakarta-00-98756-r7r7kb), [Natal](https://www.idntimes.com/life/inspiration/jadwal-misa-natal-2026-gereja-katolik-jakarta-00-98756-rtvdrr)).
Not found, so the usual Sunday times are suggested: Minggu Paskah in both churches, Minggu Palma at Pegangsaan Dua. Not found and left empty: Sabtu Suci at Pegangsaan Dua. The page asks the pengurus to check the times.

## Kelompok, jadwal and jaga

The rules come from the pengurus' own spreadsheet (September 2026 to March 2027), checked by script. No names from it are in this repository.

| What the lists show | In `js/maker.js` |
|---|---|
| Kakak adik are in the same kelompok | They are placed and moved together |
| About as many children, and as many new ones, in each of 14 kelompok | Size and level are balanced |
| Six Masses a weekend, never the same kelompok twice | Same. Two weekends in a row only when there is no other way |
| Saturday 18.30: the five kelompok of Sunday and the one of the next Saturday practise (27 of 29 lists exactly) | `practiceGroups()` follows from the rota |
| Pengurus 1 is the kelompok's own pengurus, Pengurus 2 goes round | Same, and nobody guards two Masses less than two and a half hours apart |
| "X gantiin Y" when somebody is away | Worked out after "Siapa berhalangan?" |

The 14 colours are the spreadsheet's cell colours. The letter is always written on them, so nobody depends on colour alone.
