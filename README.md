# 🏀 Bounce

Find out where readers bounce from an article before you publish it.

Paste a draft, send each test reader a private link, and see which paragraph loses them. The moment they're done with it, readers press **I'mma bounce** and say why, if they feel like it.

There's a basketball. It bounces. Tap it and it goes *glub*.

## How it works

**The writer** signs in with a username and password and gets four tabs per article:

| Tab | What it does |
| --- | --- |
| Write | A proper editor: three heading levels, bold, italics, underline, strikethrough, links, lists, quotes, section breaks, undo. Paste from Google Docs or Word and it tidies up what comes in; images don't carry over. Saves as you type. |
| Preview | The real reading page at phone or desktop size, including the password screen. Nothing is recorded. |
| Readers | One password per article and a separate link per person. Links expire after 14 days and can be turned off. |
| Results | How many are still reading at the end of each section, what people said, and a grid of every reader against every paragraph. **Share report** gives you a read-only link. |

**Whoever you share the report with** opens a link and enters the article password. They see live results for that one version and can't change anything. Readers show as Reader 1, Reader 2 and so on unless you choose to show names. The report includes the article's paragraphs, so treat the link like the draft itself.

**The reader** opens a link, enters the password and reads. The password page tells them their reading time, bounce point and comments go to the writer and anyone they share the results with. The bounce button asks them to confirm the paragraph first, so a curious tap doesn't count.

Adding the first reader fixes that version's text, so the results always match what people read. Editing after that starts version 2, which needs new readers.

**Everyone else** who opens the main address gets a landing page with a waitlist. You can throw a ball through its hoop: each one is a made-up reader who runs down a sample draft and leaves where they gave up. The page also measures its own visitor with the same code real articles use, shows them where they bounced, and sends none of that anywhere. Signed-in writers go straight to their articles, and a device that has signed in before goes to the sign-in screen. Reader, report and setup links skip the landing page. It's always at `/home`.

## Reading the results

- Sections come from the article's H1 and H2 headings. H3 only counts if there's nothing bigger. Without headings, the article is split into up to six roughly equal parts, shown by paragraph number and opening words. The headline ignores those cuts and looks for the paragraphs where people actually cluster.
- **Read** means a paragraph got at least 40% of the time it takes at 240 words a minute. Anything quicker counts as **skimmed**.
- Time is shared between the paragraphs on screen, by how many of their words are visible. It pauses when the tab is hidden, or when nobody has scrolled or touched for longer than the visible text could take to read.
- **Bounced** means they pressed the button. **Slipped away** means they went quiet for an hour without saying so, and their position is worked out from the last paragraph that held their usual pace. In simulated reads that lands within one paragraph on a phone and two on a desktop.
- The button is always visible, and it's fun to press, so it may nudge people to bounce. Trust *where* they bounce more than *how many* do.
- Ten readers tell you where to look. They don't give you a percentage.

## Try the demo

```sh
npm install
npm run demo
```

Open http://localhost:8788/?demo=1. It runs on a made-up article with made-up readers and saves nothing. `?demo=1` works on a deployed site too.

## Set it up

The site is plain HTML, CSS and JavaScript with no build step. One server function on Vercel talks to a Postgres database on [Neon](https://neon.com). Both have free plans that are plenty for this.

1. **Database.** Create a Neon project and run the files in [`db/migrations`](db/migrations) in its SQL editor, in order. Any Postgres 14 or newer works.
2. **Hosting.** Import this repo into Vercel. There's nothing to configure. The function runs in Singapore; to change that, edit `regions` in [`vercel.json`](vercel.json) to sit next to your database.
3. **Connect them.** In Neon, open Integrations and add Vercel. That fills in `DATABASE_URL` for you. Redeploy once afterwards.
4. **Add a writer.** Run this in Neon's SQL editor:

   ```sql
   select app.invite('username');
   ```

   Send them `https://your-site/?setup=` followed by the code it returns. They choose their own password. The link works once, for a week.

**Forgotten password?** Run the same `app.invite` line again. The new link resets the password and signs out their other devices.

**See the waitlist:** `select * from app.waitlist order by created_at;` in Neon. The site can add to it and has no way to read it back.

**Your own address:** change `bounce-six-inky.vercel.app` in `public/home.html` to yours, so link previews and search engines point to the right place.

**Remove a writer:** `delete from app.editors where username = 'username';` Their articles stay.

## Security

- The browser never talks to the database. It can only call a fixed list of functions in [`api/rpc.js`](api/rpc.js), and writer functions check the sign-in inside the database every time.
- Passwords are hashed with scrypt and a random salt. Sign-in lasts 30 days in a cookie that page scripts can't read, and only a hash of it is stored. Eight wrong passwords from one network address hold up that visitor for 15 minutes, not the writer, so a stranger guessing can't lock anyone out. A crowd guessing one username is stopped too, except on devices that writer has signed in on.
- Reader and report links need the link plus the article password. Ten wrong passwords lock that link for 15 minutes. Nothing about the article, including its title, is sent before the password is right.
- The waitlist takes up to 20 sign-ups an hour from one address and drops bots that fill in a hidden field. Network addresses are only kept as a keyed hash, for a day.
- Hidden names and reader links are removed from shared reports on the server, not just out of sight on the page.
- Article text is stored as data and drawn as text, so pasted markup can't run.
- The article password is readable by writers on purpose, so they can share it. Don't reuse a personal one.
- All writers see all articles. There are no separate workspaces.
- A reader can still take a screenshot. No web page can prevent that.

`DATABASE_URL` is a secret. It belongs in Vercel's settings, never in this repo.

## Layout

```
public/          the site
  home.html      the landing page, with home.css and home.js
  court.js       its playable hoop: ball, net and made-up readers
  app.html       everything else: writers, readers and reports
  app.js         writer's screens, sign-in and routing
  reader.js      password page, reading page, time tracking
  results.js     works out where each reader bounced, draws the results
  ball.js        the basketball and its glub
  blocks.js      turns pasted text into paragraphs, and back
  api.js         calls to the server
  demo.js        the same calls, answered from made-up data
api/rpc.js       the one server function
lib/             database connection and sign-in
editor/          source of the text editor, built with TipTap
db/migrations/   the database
test/            end-to-end tests
vercel.json      who gets the landing page and who goes straight to the app
```

## Change the editor

The text editor is the one part with a build step. After editing `editor/editor.js` or `public/blocks.js`, run `npm run editor` and commit the new `public/vendor-editor.js`.

## Test

```sh
npm install
pip install playwright
npm test
```

This needs Postgres and Chrome installed. It starts a throwaway database and runs the real server function against it. Then it sets up a writer, pastes a draft, adds readers, reads on a phone-sized screen, bounces, comes back, finishes, shares the report, and checks what strangers can't do.

`npm run test:accuracy` sends 43 simulated readers through real links with known behaviour (finishing, bouncing, vanishing, skimming, losing signal, leaving the phone on a table) and compares it with what the results say. It also checks that Preview records nothing and matches the page readers get.

## Credits

Set in [Geist](https://vercel.com/font), under the SIL Open Font License. The editor is [TipTap](https://tiptap.dev), under the MIT licence.
