# MageSchool

A game about founding a school of magic. Every great discovery takes longer to reach than one person has: a scholar must first learn what the last one knew, and only then has the years that are left to go a little further. Inspired by *Ars Longa, Vita Brevis*.

## Run it

You need [Node](https://nodejs.org) 20 or newer. There is nothing to install.

    npm start        # then open http://localhost:5173
    npm test         # rules, packs, and an 80-year automated playthrough
    npm run index    # after adding files to a pack: checks them for mistakes
    npm run bundle   # makes dist/, for putting the game on a website

## How it fits together

| Folder | What is in it |
| --- | --- |
| `packs/` | All content: magic, objects, rooms, tasks, events, people, balance numbers and sprites. One file per thing. |
| `engine/` | The simulation. It knows kinds of content, never particular items. |
| `ui/` | Drawing and panels. |
| `tools/` | Local server, pack checker, bundler. |
| `tests/` | Automated tests, including a bot that plays the game. |

To change or add content, read [MODDING.md](MODDING.md).

## The rules in short

- A day in the game stands for a season, so four days make a year. A scholar's working life is about 180 days.
- Learning is fastest around age 12 to 18, research peaks near 38, and teaching keeps improving until 60. The curves are in `packs/core/rules/life.json`.
- Study speed multiplies age, source (alone, book, someone to ask, teacher), desk, surroundings, library size, talent and spirits. The person panel shows every factor.
- To research a topic, one person must hold all its foundations at the required level at the same time. Unused knowledge fades.
- A discovery belongs to whoever made it. If they die before teaching or writing it down, it is lost, and must be researched again at half cost.
- Every author builds on the book before theirs, so textbooks get clearer over generations, and later scholars reach the frontier younger.
