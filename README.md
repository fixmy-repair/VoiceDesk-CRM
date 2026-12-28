<p align="center"><img src="VoiceDesk-CRM.png" width="116" alt="VoiceDesk CRM"></p>

<h1 align="center">VoiceDesk CRM</h1>
<p align="center">Customer records, repair tickets and follow-ups alongside Google Voice.</p>

<p align="center"><a href="https://github.com/fixmy-repair/VoiceDesk-CRM/releases/latest">Download the latest release</a> · <a href="GUIDE.md">User guide</a> · <a href="CHANGELOG.md">Changelog</a></p>

VoiceDesk is a Chrome side panel for repair shops using MyRepairApp. Open a Google Voice conversation to see a matching customer's tags, open repairs and notes. Save unknown callers locally and choose when to sync them.

## What you can do

- **Manage follow-ups.** Filter customers by tag, pin work lists and jump back into a conversation.
- **Track repairs.** Open a ticket from the sidebar and let background checks update tags as work progresses.
- **Keep notes with the job.** Queue a note for the next eligible ticket or keep it on your device. Transferred notes stay off invoices.
- **Personalize the sidebar.** Choose a theme, colors, logo and light or dark mode.
- **Try optional Voice features.** Show names and tags in the Messages list or hide the idle dialer.

## Install

1. Download [VoiceDesk-CRM-v0.23.7.zip](https://github.com/fixmy-repair/VoiceDesk-CRM/releases/download/v0.23.7/VoiceDesk-CRM-v0.23.7.zip) and extract it to a permanent folder.
2. In Chrome 116 or later, open `chrome://extensions`, enable **Developer mode** and select **Load unpacked**.
3. Choose the extracted `FixMY-Tags/extension` folder containing `manifest.json`.
4. Open the side panel and go to **Settings → Connection**. Enter your MyRepairApp API key and a passphrase to protect it, then select **Test & save**.
5. Refresh Google Voice and open a conversation. To use the project logo in the sidebar, download [VoiceDesk-CRM.png](VoiceDesk-CRM.png) and select **Upload logo** in Appearance.

For upgrades, replace the extension files in the same folder and reload the extension. [Set up backups](GUIDE.md#backups-and-migration) before uninstalling.

## Privacy and permissions

The extension connects directly to MyRepairApp. It does not automate calls or messages. Keep your API key and backup files private. Backups contain readable customer data. A passphrase protects the saved API key only. Unlock after restarting Chrome to resume background checks.

Experimental features are off by default. Matching visible numbers may conflict with the [Google Voice Acceptable Use Policy](https://support.google.com/voice/answer/9230450). Review the warning before enabling it.

This independent project is not affiliated with Google or MyRepairApp.

## Development

Load the repository's `extension` folder directly. No build or native helper is required. Run the tests with Node.js 26 using `node --test tests/*.test.mjs`. The `bridge` directory supports legacy regression tests and is excluded from the extension ZIP.

Record changes under **Unreleased** in [CHANGELOG.md](CHANGELOG.md) following [Keep a Changelog](https://keepachangelog.com/en/1.1.0/).
