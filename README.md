# 🏀 Bounce

Find out where readers bounce from an article before you publish it.

Paste a draft, send each test reader a private link, and see which paragraph loses them. The moment they're done with it, readers press **I'mma bounce** and say why, if they feel like it.

There's a basketball. It bounces. Tap it and it goes *glub*.

> **Status:** the app and database code work and are tested together. There's no hosted version yet, because the backend host hasn't been picked. The demo runs without one.

## How it works

**The writer** signs in with Google and gets four tabs per article:

| Tab | What it does |
| --- | --- |
| Write | Paste from Google Docs or Word. Headings, bold, italics, quotes, lists and links carry over; images don't. Saves as you type. |
| Preview | The real reading page at phone or desktop size, including the password screen. Nothing is recorded. |
| Readers | One password per article and a separate link per person. Links expire after 14 days and can be turned off. |
| Results | How many are still reading at the end of each section, what people said, and a grid of every reader against every paragraph. **Share report** gives you a read-only link. |

**Whoever you share the report with** opens a link and enters the article password. They see live results for that one version and can't change anything. Readers show as Reader 1, Reader 2 and so on unless you choose to show names. The report includes the article's paragraphs, so treat the link like the draft itself.

**The reader** opens a link, enters the password and reads. The password page tells them their reading time, bounce point and comments go to the writer and anyone they share the results with. The bounce button asks them to confirm the paragraph first, so a curious tap doesn't count.

Adding the first reader fixes that version's text, so the results always match what people read. Editing after that starts version 2, which needs new readers.

## Reading the results

- Sections come from the article's headings. Without headings, the article is split into up to six roughly equal parts, shown by paragraph number and opening words. The headline ignores those cuts and looks for the paragraphs where people actually cluster.
- **Read** means a paragraph got at least 40% of the time it takes at 240 words a minute. Anything quicker counts as **skimmed**.
- Time is shared between the paragraphs on screen, by how many of their words are visible. It pauses when the tab is hidden, or when nobody has scrolled or touched for longer than the visible text could take to read.
- **Bounced** means they pressed the button. **Slipped away** means they went quiet for an hour without saying so, and their position is accurate to about one screen.
- The button is always visible, and it's fun to press, so it may nudge people to bounce. Trust *where* they bounce more than *how many* do.
- Ten readers tell you where to look. They don't give you a percentage.

## Try the demo

```sh
npm install
npm run demo
```

Open http://localhost:8788. It runs on a made-up article with made-up readers and saves nothing.

## Set it up

The site is plain HTML, CSS and JavaScript with no build step. The code is currently wired for Supabase, which handles the database and Google sign-in. The database itself is ordinary Postgres, so another Postgres host works with changes to `site/api.js` and the sign-in check.

1. **Database.** Create a Supabase project and run [`db/migrations/0001_bounce.sql`](db/migrations/0001_bounce.sql) in the SQL editor.
2. **Editors.** Only people on this list can sign in to write. Use lowercase addresses:

   ```sql
   insert into app.editors (email) values ('writer@gmail.com');
   ```

3. **Google sign-in.**
   - In Google Cloud, create an OAuth client of type *Web application*.
   - Add `https://<project-ref>.supabase.co/auth/v1/callback` as an authorised redirect URI.
   - In Supabase, open Authentication, then the Google provider, and paste in the client ID and secret.
   - In Supabase's URL configuration, set the site URL to your deployed address.
4. **Config.** In [`site/config.js`](site/config.js), set `demo` to `false` and fill in the project URL and publishable key.
5. **Hosting.** Deploy the `site` folder. On Vercel, set the root directory to `site`, with no framework and no build command.

## Security

- Tables sit in a schema the API doesn't expose. The browser can only call a fixed set of database functions.
- Editor functions check two things on every call: the address is on the list, and the person signed in through Google.
- Reader functions need a link token plus the password. Ten wrong passwords lock that link for 15 minutes. Nothing about the article, including its title, is sent before the password is right.
- Report links work the same way as reader links. Hidden names and reader links are removed on the server, not just out of sight on the page.
- Article text is stored as data and drawn as text, so pasted markup can't run.
- The article password is readable by editors on purpose, so they can share it. Don't reuse a personal one.
- A reader can still take a screenshot. No web page can prevent that.

The secret key and the Google client secret never belong in this repo.

## Layout

```
site/            what gets deployed
  app.js         writer's screens and routing
  reader.js      password page, reading page, time tracking
  results.js     works out where each reader bounced, draws the results
  ball.js        the basketball and its glub
  blocks.js      turns pasted text into paragraphs, and back
  api.js         calls to Supabase
  demo.js        the same calls, answered from made-up data
db/migrations/   the database
test/            end-to-end test
```

## Test

```sh
npm install
pip install playwright
npm test
```

This needs Postgres and Chrome installed. It starts a throwaway database, then pastes a draft, adds readers, reads on a phone-sized screen, bounces, comes back, finishes, and checks what strangers can't do. It uses a stand-in for Supabase, so it doesn't cover Google sign-in itself.

## Credits

Set in [Geist](https://vercel.com/font), under the SIL Open Font License. `site/vendor-supabase.js` is [supabase-js](https://github.com/supabase/supabase-js), under the MIT licence.
