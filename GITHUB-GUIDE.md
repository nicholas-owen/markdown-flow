# Working together on GitHub with markdown-flow

A step-by-step guide for teams, written for people who have never used GitHub.

With markdown-flow, your team can keep shared documents on GitHub and change them safely, without learning Git, the command line or most of GitHub's website. You open a file, write, and press **Save**. markdown-flow keeps your changes apart until someone has checked them.

The pictures in this guide use a made-up team handbook. Shortcuts are for Windows and Linux; on a Mac, use `Cmd` where it says `Ctrl`.

## Contents

- [The idea in one minute](#the-idea-in-one-minute)
- [Words you'll see](#words-youll-see)
- [Part 1: setting up, for the team's owner (once)](#part-1-setting-up-for-the-teams-owner-once)
- [Part 2: getting started, for everyone (once)](#part-2-getting-started-for-everyone-once)
- [Part 3: making a change, every day](#part-3-making-a-change-every-day)
- [Part 4: reviewing someone's proposal](#part-4-reviewing-someones-proposal)
- [Part 5: when things overlap](#part-5-when-things-overlap)
- [Part 6: working like an expert](#part-6-working-like-an-expert)
- [When something goes wrong](#when-something-goes-wrong)
- [What markdown-flow doesn't do yet](#what-markdown-flow-doesnt-do-yet)

## The idea in one minute

Your team's documents live in a **repository** on GitHub, which is a shared folder that remembers every change ever made.

There is always one **main version**: the one everyone reads. Nobody changes it directly. Instead:

1. **You change a file and press Save.** markdown-flow puts your change in a **proposal**, your own copy that nobody else is editing. The main version stays as it was.
2. **When you're happy, you send the proposal for review.** A colleague reads it and can leave comments.
3. **The reviewer approves it and merges it.** Your change becomes part of the main version, for everyone.

![Diagram: Viewing, the main version. Step 1: edit a file, press Save, choose Start proposal. Draft, your proposal. Step 2: Send for review. In review. Step 3: a reviewer approves and merges it on GitHub. Published, part of the main version. Side notes: if it says Main changed, choose Bring in latest; if a proposal is closed without merging, switch to the main version or keep working.](assets/guides/github/journey.svg)

Nothing you do in markdown-flow can overwrite the main version or someone else's work.

## Words you'll see

GitHub has its own words for these things. markdown-flow uses plain ones, but you'll meet GitHub's in emails and on its website.

| On GitHub | In markdown-flow | What it means |
|---|---|---|
| Repository (or "repo") | Repository | A shared folder of files, with the history of every change. |
| `main` branch | The main version | The finished version everyone reads. |
| Branch | Your proposal's own copy | A separate copy of the files where your changes go. markdown-flow names yours `mf/<your GitHub name>/…`. |
| Commit | A save | One saved change, with who made it and when. |
| Pull request | Proposal | A request to bring your copy's changes into the main version. |
| Draft pull request | **Draft** | A proposal that isn't ready for others yet. |
| Ready for review | **In review** | A proposal waiting for someone to check it. |
| Merge | **Published** | Your changes have been brought into the main version. |
| Merge conflict | Both changed the same lines | Two people changed the same part of a file; someone has to choose. |
| Collaborator | A member of the team | Someone allowed to change the repository. |
| GitHub App | The markdown-flow app on GitHub | The permission that lets markdown-flow reach the repositories you choose, and nothing else. |

## Part 1: setting up, for the team's owner (once)

One person does this once for the whole team: usually whoever looks after the documents. It takes about 15 minutes. Everyone else can skip to [Part 2](#part-2-getting-started-for-everyone-once).

### 1. Create your GitHub account

1. Go to [github.com/signup](https://github.com/signup) and follow the steps. The free plan is enough.
2. Confirm your email address when GitHub sends you a code.
3. Recommended: turn on two-factor authentication, under your picture (top right) → **Settings** → **Password and authentication**. GitHub may require it anyway.

### 2. Optional: create an organisation for your team

An **organisation** is a shared account that owns your team's repositories, so they don't belong to one person. It's worth it for any team that will last.

1. Click the **+** at the top right of GitHub, then **New organization**.
2. Choose the **Free** plan, give it a name (for example `riverside-team`) and your email.

You can skip this and keep the repository in your own account; everything else works the same.

### 3. Create the repository

1. Click the **+** at the top right, then **New repository**.
2. **Owner:** your organisation (or yourself). **Repository name:** something short, such as `team-handbook`.
3. Choose **Private** unless the documents are meant for the public.
4. Turn on **Add a README** (or tick **Add a README file**), so the repository starts with one file.
5. Click **Create repository**.

### 4. Invite your team

Each person needs a GitHub account first. Ask them for their GitHub name: the short name on their profile, such as `alex-kim`.

- **Repository in your own account:** in the repository, open **Settings** → **Collaborators** → **Add people**, type their GitHub name, and add them.
- **Repository in an organisation:** in the repository, open **Settings** → **Collaborators and teams** → **Add people**, and give them the **Write** role. (Or invite them to the organisation under **People** → **Invite member**, then give them Write access to the repository.)

They'll get an email invitation to accept. Until they accept, they can't open the repository.

### 5. Install the markdown-flow app on the repository

This lets markdown-flow reach the repository, for everyone in the team. You only need to do it once per account.

1. Open the [markdown-flow app's page on GitHub][app] and click **Install** (or **Configure**, if it's already installed somewhere).
2. Choose the account that owns the repository: your organisation, or yourself.
3. Choose **Only select repositories**, and pick your repository. You can add more later.
4. GitHub lists what markdown-flow may do: read the repository's details, and read and write its **contents** and **pull requests**. Click **Install**.

markdown-flow can't reach any repository you didn't pick here, and it never sees anyone's password.

If you installed markdown-flow before version 0.7, GitHub will ask you to approve the new permission to save. Until you approve it, repositories open read-only.

### 6. Recommended: protect the main version

markdown-flow never writes to the main version, but someone on GitHub's website could. A rule makes sure every change goes through a proposal and a review.

1. In the repository, open **Settings** → **Rules** → **Rulesets** → **New ruleset** → **New branch ruleset**.
2. Name it `Protect main`, set **Enforcement status** to **Active**.
3. Under **Target branches**, click **Add target** → **Include default branch**.
4. Tick **Require a pull request before merging**, and set **Required approvals** to `1`.
5. Click **Create**.

Now each proposal needs one other person's approval before it can be merged. (GitHub doesn't let people approve their own.)

On GitHub's free plans, rules only apply to **public** repositories. For a private repository they need a paid plan (GitHub Team for an organisation, or GitHub Pro for a personal account). Without one, agree as a team that changes go through markdown-flow proposals.

Don't add a rule that limits branch names unless you allow `mf/*`, or markdown-flow won't be able to start proposals.

## Part 2: getting started, for everyone (once)

### 1. Get a GitHub account and accept the invitation

1. Create a free account at [github.com/signup](https://github.com/signup), and send your GitHub name to your team's owner.
2. Accept the invitation from the email GitHub sends you, or from [github.com/notifications](https://github.com/notifications).

### 2. Install markdown-flow

1. Go to the markdown-flow website, [nicholas-owen.github.io/markdown-flow](https://nicholas-owen.github.io/markdown-flow/#download), and scroll to the **Download** section. (The **Download Free** button at the top of the page takes you there too.)
2. The website works out whether you're on Windows, a Mac or Linux, and marks it **Detected**. If it's wrong, choose your system yourself.
3. Click **Download for Windows** (or **macOS**, or **Linux**). If you need a different file, such as the `.deb` package on Linux, pick it from the list below the button.
4. Open the file you downloaded and follow the steps the website shows beside the button.

**The first time you open it, your computer will warn you.** markdown-flow is free, and isn't signed with a paid certificate, so this is expected:

- **Windows** says "Windows protected your PC". Click **More info**, then **Run anyway**.
- **Mac** says it can't open the app. Open **System Settings** → **Privacy & Security**, scroll down, and click **Open Anyway** beside markdown-flow.

The [README](README.md#first-run-the-app-is-unsigned) has the full steps for each system. You can also download straight from the [latest release](https://github.com/nicholas-owen/markdown-flow/releases/latest) on GitHub.

markdown-flow keeps itself up to date: when there's a new version, a bar offers **Update and restart**.

### 3. Sign in to GitHub from markdown-flow

1. In markdown-flow, click **Open Repo** in the toolbar (or the purple **M** at the top left, then **GitHub**).
2. Click **Sign in with GitHub**.

   ![The GitHub window in markdown-flow, saying: Sign in on github.com to open your repositories here. markdown-flow never sees your password. Below it is the Sign in with GitHub button.](assets/guides/github/signin.png)

3. Your web browser opens GitHub's sign-in page, and markdown-flow shows a short code.

   ![markdown-flow showing a sign-in code in large letters, WDJB-MJHT, with the words: Enter this code on the GitHub page that just opened, then approve. Buttons: Open GitHub again, and Cancel.](assets/guides/github/code.png)

4. In the browser, sign in to GitHub if asked, type the code, then click **Continue** and **Authorize**.
5. Go back to markdown-flow. It notices by itself that you've signed in.

You stay signed in, even after restarting. markdown-flow keeps the sign-in in your computer's own secure password store.

### 4. Open your team's repository

1. Choose your repository from the **Repository** list. Leave **Branch** as it is: that's the main version.
2. Click **Open**.

   ![The GitHub window after signing in: Signed in as sam-lee. The Repository list shows riverside-team/team-handbook, the Branch list shows main, and there are buttons Open, Sign out and Add repositories.](assets/guides/github/repos.png)

The repository's files appear on the left. Click one to open it.

![markdown-flow with the team handbook open: the file list on the left (expenses.md, holidays.md, onboarding.md, README.md), onboarding.md in the middle as text, and on the right as it will look. In the toolbar, a grey pill says Viewing.](assets/guides/github/viewing.png)

The grey **Viewing** pill in the toolbar means you're reading the main version. The line at the bottom of the window says which repository and version you're in.

If your repository isn't in the list, the markdown-flow app isn't installed on it yet (ask your owner), or you haven't accepted the invitation.

## Part 3: making a change, every day

### 1. Edit and save

Change the file as you would any document, then press **Save** (or `Ctrl+S`).

The first time, markdown-flow asks you to confirm:

> **Start a proposal in riverside-team/team-handbook?**
>
> markdown-flow will make a branch of your own, mf/sam-lee/…, and save your changes there. The main version doesn't change unless someone merges your proposal on GitHub.

Click **Start proposal**. The pill turns **Draft**: you're now working in your own proposal.

### 2. Keep going

Every later **Save** adds to the same proposal: in this file or any other file of the repository. Save as often as you like; each save is kept in the proposal's history.

Files on GitHub are only saved when you press **Save**. **Autosave** only saves files on your own computer, so nothing reaches your team half-finished.

### 3. Check your changes

Click the **Draft** pill to see what you can do.

![The Draft pill's menu. It names the repository, the proposal's branch and the file, and says: Update Onboarding. Your proposal. Saving adds to it. The main version doesn't change unless someone merges it on GitHub. Below are Send for review, Changes, Open pull request #12, Save a copy, Open on GitHub, Copy GitHub link and Open another repository.](assets/guides/github/draft-menu.png)

**Changes** shows everything your proposal changes, compared with the main version: added lines in green with a **+**, removed lines in red with a **−**.

![The Changes window for Update Onboarding. For onboarding.md it says: updated First day; added First month. Below, the new lines are shown in green with a plus sign, for example: Set up your GitHub account, and a new First month section.](assets/guides/github/changes.png)

### 4. Send it for review

When you're ready for others to look, click the pill, then **Send for review…**.

![The Send for review window. Title: Update Onboarding. Description: Proposed in markdown-flow. Changes: onboarding.md: updated First day; added First month. Reviewers: alex-kim. A line says: Have Copilot on GitHub? Open the pull request to have it write a summary there. Buttons: Cancel and Send for review.](assets/guides/github/send.png)

1. **Title:** a short name for the change, such as "Add a first month to onboarding".
2. **Description:** markdown-flow starts it for you with a list of what changed. Add a sentence or two on **why**, and anything you'd like the reviewer to check.
3. **Reviewers:** the GitHub names of the people you'd like to check it, separated by commas. Optional: leave it empty and tell people another way.
4. Click **Send for review**, then confirm.

The pill turns green: **In review**. Your reviewers get an email from GitHub.

If you'd like help writing the description and have GitHub Copilot, click **Open the pull request** and ask Copilot there. markdown-flow doesn't send your writing to any AI.

### 5. Answer feedback

Reviewers' comments arrive by email, and show on the proposal's page on GitHub: click the pill, then **Open pull request**.

To change something they asked for, just edit the file in markdown-flow and press **Save**. Your proposal updates, and reviewers see the new version.

### 6. When it's merged

Once a reviewer merges your proposal, markdown-flow tells you the next time you come back to it:

![A bar above the document: Update Onboarding was merged into the main version. Buttons: Switch to the main version, and Dismiss.](assets/guides/github/published.png)

Click **Switch to the main version**. You're back to **Viewing**, with your change now in it. Your next save starts a new proposal.

### The pill, at a glance

| Pill | What it means | What you can do |
|---|---|---|
| ![Grey pill with a lock: Viewing](assets/guides/github/pill-viewing.png) | You're reading the main version. | Edit and **Save** to start a proposal. |
| ![Purple pill with a pencil: Draft](assets/guides/github/pill-draft.png) | Your proposal, not sent yet. | Keep saving. **Changes**, **Send for review…** |
| ![Green pill with a pencil: In review](assets/guides/github/pill-review.png) | Waiting for a reviewer. | Keep saving to answer feedback. **Changes** |
| ![Amber pill with a pencil: Main changed](assets/guides/github/pill-main-changed.png) | Others' changes reached the main version since you started. | **Bring in latest** ([Part 5](#the-main-version-moved-on)) |
| ![Grey pill with a lock: Published](assets/guides/github/pill-published.png) | Merged: your change is in the main version. | **Switch to the main version** |
| ![Grey pill with a lock: Closed](assets/guides/github/pill-closed.png) | Closed without merging. | **Switch to the main version**, or keep working: saving starts a new proposal. |

The pill updates itself whenever you come back to markdown-flow.

## Part 4: reviewing someone's proposal

Reviewing and merging happen on GitHub's website for now. It takes a few clicks.

1. **Open the proposal.** Click the link in GitHub's email ("… requested your review"). Or open the repository on github.com and click the **Pull requests** tab. Proposals from markdown-flow usually carry the label `markdown-flow`.
2. **Read the changes.** Click the **Files changed** tab. Added lines are green, removed lines are red.
   - To comment on a line, point at it and click the blue **+** that appears beside it.
3. **Give your verdict.** Click **Review changes** (called **Submit review** in GitHub's newer layout). Write a note if you like, then choose:
   - **Comment:** general feedback, no decision yet.
   - **Approve:** it's good to go.
   - **Request changes:** the author should change something first.

   Then click **Submit review**.
4. **Merge it.** On the **Conversation** tab, scroll to the bottom and click **Merge pull request**, then **Confirm merge**. The change is now in the main version.
   - GitHub then offers **Delete branch**. It's safe to click: the proposal's copy is no longer needed, and its history stays.
5. **Or close it** without merging, if the change isn't wanted: **Close pull request** at the bottom of the **Conversation** tab. Say why in a comment first.

You can also read a proposal in markdown-flow: click **Open Repo**, choose the repository, and pick the proposal's branch (`mf/<their name>/…`) under **Branch**. It's for reading: markdown-flow only saves to your own proposals, so suggest changes in a comment on GitHub instead.

## Part 5: when things overlap

### The main version moved on

If others' proposals were merged while you were working on yours, the pill turns amber: **Main changed**.

![The amber Main changed pill's menu, saying: The main version has 2 newer changes that your proposal doesn't have. Bring them in to stay up to date. The first item is Bring in latest.](assets/guides/github/main-changed.png)

Click the pill, then **Bring in latest**. markdown-flow adds the newer changes to your proposal, so it's reviewed against what everyone reads now.

If you and someone else changed **the same lines**, markdown-flow changes nothing and says so. Then:

1. Click the pill → **Open pull request**.
2. On GitHub, click **Resolve conflicts** (shown where it says the branch has conflicts).
3. GitHub shows both versions of each overlapping part, between lines like these:

   ```
   <<<<<<< mf/sam-lee/update-onboarding-3f9a
   Book a 30-minute check-in with your manager.
   =======
   Book a one-hour check-in with your manager.
   >>>>>>> main
   ```

   The top part is yours, the bottom part is the main version's. Edit it into the text you want, and delete the three marker lines.
4. Click **Mark as resolved**, then **Commit merge**.
5. Back in markdown-flow, your file catches up by itself.

### Someone changed the file you're editing

If someone (or you, on another computer) saves the same proposal while you have unsaved edits, markdown-flow asks which to keep:

![A bar above the document: onboarding.md was changed on GitHub (on the website, another computer or by a co-author) while you had unsaved edits. Which version do you want? Both stay in the proposal's history. Buttons: Load theirs, and Keep mine.](assets/guides/github/conflict.png)

- **Load theirs:** show their version and drop your unsaved edits.
- **Keep mine:** save yours on top.

Either way, both versions stay in the proposal's history on GitHub, so nothing is lost.

A file you haven't changed simply reloads with the newest version, and the line at the bottom of the window says so.

### A proposal was closed without merging

![A bar above the document: Update Onboarding was closed without merging. Switch to the main version, or keep working: saving starts a new proposal. Buttons: Switch to the main version, and Keep working on it.](assets/guides/github/closed.png)

**Switch to the main version** goes back to what everyone reads. **Keep working on it** keeps your text open; your next save starts a new proposal with it.

## Part 6: working like an expert

**Keep proposals small, and send them early.** A proposal that changes one thing gets reviewed in minutes; one that changes everything waits. For now you have one proposal at a time in each repository, so finishing one before starting the next is how markdown-flow works anyway.

**Write a description that answers "why?".** The list of changes says *what*. One sentence on *why* ("New starters kept asking about…") saves the reviewer a question.

**Use the command palette.** `Ctrl+Shift+P` (or `Ctrl+P`, then type `>`) lists every command. Type `github` to see the ones for the file in front.

![The command palette with >github typed, listing: Open GitHub repo, Send for review, Show proposal changes, and Open pull request #12 on GitHub.](assets/guides/github/palette.png)

**Share a link to a file.** Click the pill → **Copy GitHub link**, and paste it into an email or chat. Anyone in the team can open it on GitHub.

**Keep a copy on your computer.** Click the pill → **Save a copy…**. Useful before a big rewrite, or to work offline. (Saving to GitHub needs an internet connection; if you're offline, your edits stay in markdown-flow until you can save.)

**Check what you're looking at.** The pill and the line at the bottom of the window always say which repository and version are in front. When the pill says **Viewing**, you're reading the main version.

![The Viewing pill's menu: riverside-team/team-handbook, main, onboarding.md. Saving starts a proposal of your own. The main version doesn't change.](assets/guides/github/viewing-menu.png)

**Ask the right reviewers.** Reviewers must be members of the repository; markdown-flow checks this before sending, and tells you if a name is wrong. You can't review your own proposal.

**Leave out passwords and keys.** GitHub refuses saves that contain something that looks like a password or access key, to protect you. Keep them out of shared documents.

## When something goes wrong

markdown-flow always keeps your edits when a save doesn't work, and says why in a bar above the document, with **Try again**.

| It says | What to do |
|---|---|
| markdown-flow isn't installed on any of your repositories yet | Ask your team's owner to install the markdown-flow app on the repository ([Part 1, step 5](#5-install-the-markdown-flow-app-on-the-repository)). |
| Not found on GitHub | Check the repository's name, that you accepted the invitation, and that the app is installed on it. |
| You can read … but not change it | You don't have Write access: ask the owner to give you the **Write** role. |
| markdown-flow doesn't have permission to save to …'s repositories yet | The owner needs to approve the app's new permissions on GitHub (they'll have an email or a notice on the app's settings page). |
| … has rules that stop markdown-flow making its own branches | A rule limits branch names. Ask the owner to allow branches starting `mf/`. |
| This organisation uses single sign-on | Click **Sign on**, sign on in your browser, then **Try again**. |
| GitHub found something that looks like a password or key | Remove it from the document, then save again. |
| Your proposal changed on GitHub since this was opened | Someone saved the same proposal first. Choose **Load theirs** or **Keep mine** in the bar. |
| Could not reach GitHub | Check your internet connection, then **Try again**. Your edits are safe. |
| Your GitHub sign-in has ended | Click **Open Repo** and sign in again. |
| markdown-flow only saves to your own proposal branches | You opened someone else's proposal. Comment on it on GitHub instead, or open the main version to start your own. |
| … can't review this | The reviewer's name is misspelt, or they aren't a member of the repository. Nothing was sent: correct the name and send again. |

## What markdown-flow doesn't do yet

- **Reviewing and merging** happen on GitHub's website ([Part 4](#part-4-reviewing-someones-proposal)).
- **One proposal at a time** in each repository.
- **Proposals to repositories you can only read** (through a "fork") aren't supported yet. You need Write access.
- **Files it can save:** notes (`.md`, `.markdown`, `.mdx`, `.txt`) and pictures (PNG, JPEG, GIF, WebP, AVIF), up to 10 MB each. It never changes SVG files or GitHub's own settings files (anything in a folder or file starting `.git`, such as `.github`).

For everything else markdown-flow does, see the [feature guide](FEATURES.md).

[app]: https://github.com/apps/markdown-flow
