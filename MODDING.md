# Modding MageSchool

Everything in the game is a file in a pack, and a pack is a folder in `packs/`. The base game is the pack `packs/core`. A mod is another folder beside it. `packs/frostbound` is a small working example to copy.

    packs/mymod/
      pack.json                 name, version, description
      topics/frostcraft.json    one file per thing, in a folder named for its kind
      objects/icebox.json
      sprites/icebox.png        a sprite is a plain PNG

1. Make the folder and add `pack.json`.
2. Add files. The file name is the thing's id, so `objects/icebox.json` is `icebox`.
3. Run `npm start` and reload the page. Tick the pack when you found a new school.
4. If something is wrong, `npm run index` names the file and the mistake.

## Add, change, replace, remove

Packs load after the base game, and later packs win.

- **Add**: use a new file name.
- **Change part of something**: use the same file name, with `"patch": true` and only the fields that differ.
- **Replace**: use the same file name, without `patch`.
- **Remove**: `{ "remove": true }`
- **Restyle**: put a PNG with the same name in your `sprites/`. No JSON needed.

## Sprites

One tile is 16 by 16 pixels. An object two tiles wide is 32 pixels wide. It can be taller than its footprint: sprites stand on the bottom edge and rise from there. People are layers (`person-robe`, `person-skin`, `person-hair`, `person-line`, `person-beard`), each a sheet of 3 columns (step, stand, step) by 3 rows (front, back, side) of 16 by 24. Draw robe, skin and hair in greys: grey pixels take on the person's colours, and coloured pixels stay as drawn.

## Kinds of content

Open any file in `packs/core` for a full example.

### topics: the magic
| Field | Meaning |
| --- | --- |
| `field` | `life`, `lore`, `elements`, `matter`, `spirit`, or a new word. People are drawn to fields. |
| `tier` | Column in the Magic panel. |
| `depth` | Hours of ordinary study to reach the basic level. About 40 a year. Higher levels cost multiples of this. |
| `research` | Research hours to discover it. |
| `requires` | `[{ "topic": "kindling", "level": "intermediate" }]`: what one person must know, all at once. |
| `lab` | Tag of the object needed to research it. Leave out for an ordinary desk. |
| `common` | `true` if anyone can learn it with no teacher or book. |
| `effects` | `yield` (`task`, `mult`) helps everyone while someone alive is at least intermediate. `skill` (`task`, `add`) helps only the person who knows it. `lifespan` (`add` years). |
| `wins`, `ending` | Marks the last magic, and what to say when it falls. |

### Knowledge levels
The levels are `basic`, `intermediate`, `advanced`, `master` and `transcendent`. Use these names wherever a file asks for a level. They are defined under `ranks` in `rules/learning.json`: `effort` is the cost of each step, as a multiple of a topic's `depth`. Behind the names is a score, where each level is worth 20 points, and a plain number works too if you want a requirement between two levels.

### objects
`size` in tiles, `cost`, `where` (`inside`, `outside`, `any`), `category` (build menu tab), `sprite`, `blurb`, `needsTopic`, and:
- `tags`: what it can be used as. Tasks look for tags: `bed`, `table`, `stove`, `desk`, `lectern`, `clinic`, `garden`, `still`, `lab`, `instrument`, `leisure`, or your own.
- `seats`: how many people can use it at once. `use`: where they stand, as `[dx, dy]` from its top left tile.
- `provides`: needs filled each hour, such as `{ "rest": 14 }`.
- `boosts`: `[{ "task": "study", "add": 0.1 }]` helps everyone doing that task in the same room. Two different things add up, two of the same do not.
- `holds` (books), `students` (extra pupils), `keepsNotes` (share of a dead researcher's work saved), `quality` (how strongly people prefer it), `glow` (light radius in pixels), `flat` (can be walked on), `upkeep`.

### rooms
`size` including walls, `cost`, `upkeep`, `needsTopic`, `floor` and `wall` sprite names. A wall also needs a `<wall>-cap` sprite.

### tasks
`kind` picks the behaviour: `need`, `work`, `study`, `teach`, `research` or `write`. `at` is the tag of the object it needs. Work tasks have `gives` and `uses` (amounts per hour), `skill` (`topic`, `min`), `helps` (`[{ "topic": "kindling", "add": 0.8 }]`: knowledge that is not required but makes the work faster, by up to `add` at 100 points), and `without` (output share when supplies run out; leave out to stop work instead). `feeds` fills needs while working.

### events
`text` can use `{name}` for the person picked by `subject`. Use `effects` for something that simply happens, or `choices`, each with a `label`, optional `cost`, `effects`, `result`, or a `gamble` (`chance`, `win`, `lose`, `winText`, `loseText`). `weight`, `cooldownYears` and `once` control how often it comes up.

**Conditions** for `when`, used by events, milestones and people: `year`, `renown`, `people`, `scholars`, `staff`, `books`, `deaths`, `rooms`, `discoveries` (each `{ "min": 1, "max": 9 }`), `resources`, `objects`, `tags`, `found`, `notFound`, `hasGoal`, `mastery`, `season`, `flag`, `notFlag`.

**Effects**: `give` (`res`, `amount`), `renown`, `need` (`to`: `all`, `scholars` or `subject`), `learn`, `years`, `buff` (`task`, `mult`, `days`), `insight` (`hours`), `book`, `join`, `leave`, `flag`.

Both lists live in `engine/effects.js`. A new entry there is one line, and every pack can then use it.

### tags
A label for a group of people, which can also dress them. `color` is its dot in the lists. `auto` gives it by rule, and any one part is enough: `kinds`, `roles`, `people` (each a list), `deeds` (a number of books and discoveries) or `level` (reached in any magic). Leave `auto` out for a tag the player hands out, such as a house. `look` can set `robe`, `hair` and `wear`: `{ "robe": "#c2483f", "wear": { "hat": { "id": "chefs-hat" } } }`. Where two tags disagree, the higher `order` wins. Players can change all of this in the game, and their changes live in the save.

### wear
Hats, glasses, scarves and so on. `slot` is `hat`, `face`, `neck` or `beard`, or your own, added to `looks.slots` in a rules file. `sprite` is one of two shapes:
- 16 by 16: one picture that sits on the head in every direction. `y` moves it down.
- 48 by 72: a sheet laid out like the people layers, for things that look different from each side.

Grey pixels take the item's `color`, which can be a colour, `robe` or `hair`. Leave `color` out if the item should never be tinted.

### The rest
- `resources`: name, icon, buy and sell price.
- `needs`: how fast each drains, and who has it.
- `roles`: the timetables a school starts with, as `day`: `morning`, `afternoon`, `evening` and `night`. A part left out is spent asleep. `kinds` is who can hold one: `scholar`, `staff` or both.
- `traits`: multipliers in `mods`: `learn`, `teach`, `research`, `write`, `work`, `forget`, `drain.<need>`; and `years` of life.
- `people`: who turns up at the gate, at what age, for what cost and wage, and `when`.
- `milestones`: the hints in the corner, and their rewards.
- `scenarios`: the starting place, people and stores.
- `rules/research.json`: `hideDistant` hides every magic the school could not start on yet, along with the objects it opens. Set it to `false` to show the whole tree.
- `rules/time.json`: `slots` are the hours of each part of the timetable. `clock` sets how many real seconds an hour takes, the speed buttons, and how fast time runs while the whole school is asleep. `rise` is how long before the end of the night the well rested get up. `pace` is how much an hour of learning, research or work achieves, so a career can be made longer or shorter without changing the clock. Walking speed, in tiles an hour, is `walk` and `hurry` in `rules/life.json`.
- `rules/places.json`: which object tags a person can be given as their own. `keep` makes people settle into one by themselves, and `share` lets others borrow it.
- `rules`: every balance number, including the age curves, names and seasons. All files here merge into one, so a mod can change a single number: put it in a file with a new name, such as `rules/mymod.json`.
