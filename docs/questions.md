# Questions for James

Things to settle before we trust fieldpickWeb's Spring and Fall results. Background is in
[findings.md](findings.md). Add answers inline; keep team codes only (no names).

## Data

1. **Spring 2026 results:** could we get the solved schedule (`data/calendar.pkl` or the published
   SportsConnect CSV, team codes only) to score our solve against yours?
2. **Spring 2025:** is jkrauska/fieldpick's `sportsConnect.csv` (505 games, 3/1–5/18/2025) the final
   published schedule? Are its inputs anywhere?
3. **Juniors renumbering:** after the withdrawal, how do the 7-team codes map to the original 8?

## Which rules are policy, and which were workarounds?

Many per-division constraints look like fixes for one bad CBC result ("fixes Majors_01 with
0 Saturdays"). We'd rather keep policy rules and let the better solver drop the rest.

4. **AA:** Tepper exactly 2 for AA_01/05/06/10 and exactly 1 for everyone else. Policy, or a one-off?
5. **Majors:**
   - ≥2 games on Treasure Island and ≤4 TI weeknights.
   - ≥2 Saturdays and ≥2 Sundays.
   - Majors_07 ≤3 Thursdays.
   - The good/bad field counts.

   Which of these are league rules?
6. **Rookie:**
   - Exactly 1 Friday.
   - Kimbell D2+D3 2–3.
   - ≤3 Rossi, ≤4 Aptos, ≤1 Balboa.
   - The AL/NL cross-league rule: does every AL team really have to meet every NL team?
7. **Juniors:**
   - ≥1 at each West Sunset field.
   - ≤1 Big Rec Graham, ≤1 Moscone.
   - ≤2 Crocker.
   - Wednesday/Friday balance.
8. **Fall 2026:** the 33 "workaround" pins were imported switched off. Are any of them really league
   requests?
9. **Challenger:** the Sunday 13:30 Tepper + Riordan block is reserved all season. Is that fixed
   league policy (so it should be in every Spring season), and are there other TI carve-outs
   we're missing (e.g. Ketcham)?

## Rule definitions

10. **Weeks:** Saturday-start weeks counted from the first Saturday. Is that right for every rule
   ("2 games a week", "1 weeknight a week", "every weekend")?
11. **Back-to-back:** AAA may play Sat+Sun back-to-back at most once a season. Should other
    divisions get that too, or none?
12. **Game counts:** should Tee Ball and Lower Farm have a fixed number of games, or
    "as many as the slots allow"?
13. **Opponent balance:** for divisions with no explicit min, is "every pair meets ⌊g/(n−1)⌋ or
    ⌈g/(n−1)⌉ times" the goal?
14. **Field quality:** good/bad field lists differ by division (Majors includes Jackson Park D2,
    Lower Farm doesn't). Is there a single league-wide list?
15. **Field-balance fudge** varies from 0 to 4 by division. Are these deliberate, or whatever made
    CBC feasible? We'd rather use a soft penalty and report the spread.

## Coach links

16. Is the shared-coach list in `pulp*.py` complete for Spring 2026 (6 pairs)? Fall links 01 and 02
    are marked relaxed. Why: different practice times, or an accepted conflict?
17. **Lower Farm (Fall):** LowerFarm_01 shares coaches with Seniors_04 and TeeBall_09, and with
    those divisions solved first it always loses one of the two. Is a conflict acceptable there,
    or should LF be solved earlier or together with Tee Ball?

## Process

18. **Solve order:** AAA+JR are solved jointly in Spring. Was that for the shared coaches, or
    for capacity? Would you be happy for the order to be chosen automatically from the shared
    slots and links?
19. **Hand edits:** `run.sh --publish-only` exists for hand-tweaked schedules. What gets edited by
    hand after a solve? Those are rules we're missing.
