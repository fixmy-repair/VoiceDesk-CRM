# VoiceDesk CRM for Google Voice 0.23.7

**Release milestone · December 28, 2026**

Match Google Voice conversations to MyRepairApp customers, track repairs and organize follow-ups from Chrome’s side panel.

- Save unknown callers locally and sync them when ready.
- Search customers, manage color-coded tags and pin follow-up lists.
- Track ticket status and returning customers with background checks.
- Add internal notes and queue them for the next eligible repair.
- Customize themes, protect the API key and back up local data.
- Optionally show names and tags in Voice or hide the idle dialer.

[Release notes and version history](CHANGELOG.md) · [Installation and setup](#connect-directly-to-myrepairapp)

## Connect directly to MyRepairApp

1. Keep the current Chrome profile and unpacked extension path. Replace the contents of the existing extension folder with the new extension files. Reload VoiceDesk at chrome://extensions and allow access to www.myrepairapp.com. Refresh open Google Voice tabs. For a first installation, enable Developer mode and choose Load unpacked on the extension folder.
2. In the sidebar, open Settings → Connection. Paste your MyRepairApp API key and click Test & save. This tests read access to the customer directory before saving. Reading tickets and adding internal notes require the corresponding API access. Use a separate key for VoiceDesk where available. Keep one shop per Chrome profile.
3. If you have existing notes, reconnect the folder described below before writing new notes. Confirm the backup timestamp and check a known customer. The previous Mac installer, Node.js and website project are no longer needed. An existing helper registration can remain unused.

The extension worker calls https://www.myrepairapp.com/api/v2/ directly. Settings → Connection → Protect saved key replaces the existing unencrypted IndexedDB entry with an AES-256-GCM record using a random salt, random IV and PBKDF2-SHA256 (600,000 iterations). Enter and confirm a unique passphrase of 12 or more characters. For a new key enter the passphrase before Test & save. Leaving it blank on initial setup retains unencrypted storage. Already protected keys require a passphrase on replacement. The passphrase is never saved. Chrome storage.session holds the unlocked key in memory until Lock now, browser restart, extension reload, disable or update. Unlock for background checks and note transfers. This protects the saved key only. It does not secure a compromised browser, erase old disk copies or encrypt tags and notes. Rotate previously exposed keys in MyRepairApp. The key does not go to Voice, Chrome Sync, tag backups or note files. Test & save leaves the old key in place if the test fails. Remove key deletes the extension’s saved copy. It does not revoke a key at MyRepairApp. Use a separate browser profile on a shared device.

## Local contacts and optional sync

Open an unmatched direct conversation and wait for the directory check. The phone is filled in. Add a name, nickname or email if known, or save just the number. Use Save locally, then choose Follow Up or any tag. Local contacts appear in Customers, tag lists, quick tabs and optional Voice labels. Use Edit to update their details. Local names, emails and numbers are stored with tag assignments in Chrome and included in readable folder backups when enabled. Keep that folder private. You can add notes before linking. Ticket access starts once linked.

Sync to MyRepairApp checks the directory again. Confirm Link customer to use an existing match without changing its details, or review the first name, last name and phone before selecting Create customer. Email appears directly below Phone and is omitted when blank. Tax exemption defaults to No. The extension sends a JSON boolean by default. When the API explicitly requests a recognized alternative format, Try again uses that format with the same selection. It never repeats a customer creation automatically. The API requires company, billing agent, preferred contact methods, tax exemption and address fields in the request. Unknown details are sent as blank strings or an empty preference list. Blank payment terms are omitted. Expand Additional customer details to enter other values. Customer creation requires API write access. The website and the public API may validate fields differently. If validation fails, correct the indicated fields and choose Try again. All retries recheck for duplicates. Tags remain in VoiceDesk, merged by customer ID. Shared numbers block linking. Unverified creates are never retried automatically. Check MyRepairApp, then link the verified record.

## Experimental Features

Refresh Google Voice after installing. Settings → Experimental Features is off by default. Verify the Voice account index in the warning before opting in. Only visible numeric Messages list titles for that account are matched locally to the directory. The label lookup sends no Voice numbers to MyRepairApp. Explicit customer creation sends the reviewed number. Unique matches show the customer name and a colored tag. Hover for the original number and full tag list. Turn off to restore the page. Google contacts, message contents and the conversation header are unchanged. Refresh open tabs after disabling or uninstalling the entire extension.

Force hide the dialer column independently hides the idle dialer on the selected account’s Messages page. Switching either experiment from off to on refreshes matching Messages tabs once. Repair checks, tag edits and returning to the tab update labels in place. Checks that only change timestamps leave the list alone. When the extension detects a draft or call, it applies the change in place instead. Turning a setting off restores the layout.

Google Voice prohibits data mining. This experiment may violate the terms and expose customer information on screen. Acknowledgement is not Google approval. Review https://support.google.com/voice/answer/9230450 before enabling.

## Backups and migration

Chrome-only storage is the default. Uninstalling clears extension storage, including the API key. To keep tags and customer notes outside the extension, open Settings → Tags and customer notes → Choose backup folder. Choose a dedicated private directory with read/write access. If Chrome offers persistent permission, allow it for unattended access. Reconnect if permission expires.

To import a Mac backup, choose `~/Library/Application Support/VoiceDesk CRM`. Press Command+Shift+G in the macOS folder picker to enter that path. If Chrome blocks the directory, copy the entire VoiceDesk CRM folder into a private folder under Documents and select the copy. The extension reads tags.json and imports legacy customer-notes files, including transfer status. It leaves the old per-entry files intact. Do not run the old bridge and new extension against the same backup in parallel.

The selected folder keeps tags.json, tags.previous.json when available, and voicedesk-notes.json. These files contain readable shop data. The notes file is the active store after connection. Keep the folder available. If another backup already contains conflicting tags, the extension stops instead of overwriting it. After reinstalling, reconnect the same folder before editing tags, then enter the API key again. Your logo and theme preferences stay in Chrome.

## Notes

For local customers, open their Voice conversation or choose Customers → Edit. Save a note and check the verification message. **Copy to the next repair ticket** starts checked. Uncheck it for device-only notes. Save or clear unsaved drafts before syncing. Notes are kept in Chrome or the connected private notes folder. They are excluded from the customer creation request.

Once you confirm customer creation or link to an existing customer, the saved notes follow that customer ID. The next note read or scheduled check merges them with existing notes. Only queued notes are eligible for automatic transfer, and only to a repair created after the link. A paused note stays paused. If your folder becomes unavailable, reconnect it to resume. A protected API key must be unlocked for transfers.

Open a matched Voice conversation. Assigned tags appear beneath the name. With one open repair, Notes selects that ticket. With several open repairs, choose the intended ticket in Notes. With no open repair, the destination is Customer · This device. The local option stays available when tickets open. Changing the destination only changes what you are viewing.

### Edit, delete and verify notes

In Customer · This device, choose Edit or Delete on an unsent note. Delete requires confirmation. A queued transfer pauses during either operation. Saving edits preserves the original date and resumes the queue. Cancel resumes a previously queued note. If you leave mid-edit, use Resume transfer on the paused note. An in-progress, unconfirmed or completed transfer locks the original against edits and deletion. Existing MyRepairApp notes stay unchanged.

After adding a note, the sidebar reloads the destination and checks the new record. Delayed ticket updates trigger read retries only. If a write cannot be verified, check the destination before submitting again. Automatic transfers also read the ticket back before marking the local copy as sent.

### Automatic transfer

With no open repair, **Copy to the next repair ticket** starts checked. Uncheck it to keep a note on this device. Customer notes added while an open ticket is visible start unchecked. Existing Mac-only notes stay private until you use **Queue for next ticket** or **Copy to #…**. You can cancel a pending transfer with **Keep on device only**.

The next successful sidebar or scheduled repair check looks for one new open ticket created after the note for the same MyRepairApp customer. Background checks must be enabled and Chrome running for unattended transfer. Queued customers rotate through priority checks. This is periodic and may take several minutes. The separate manual history scan remains read-only.

Each note is copied as an internal entry with invoice display off. The local original stays available and shows the ticket number. If multiple new tickets match, a repair was missed between scans or dates cannot be verified, open Customer · This device to select the destination. After an interrupted write, check the ticket before adding anything again. The extension will not automatically repeat an uncertain write.

- Ticket notes are read from MyRepairApp. Add to ticket rechecks the customer ID, ticket ID and number and submits a new internal note with invoice display disabled. Existing entries are unchanged. MyRepairApp API access must permit this operation. An unconfirmed write is never retried automatically. Reload notes and check the ticket before submitting again.
- Local notes use a private contact ID until sync links them to the MyRepairApp customer ID. They remain local unless you queue or explicitly copy them to a ticket.
- MyRepairApp ticket notes are append-only in VoiceDesk. Drafts are kept separately in memory for each destination until the sidebar closes. Avoid entering passwords, payment data or device passcodes.

Glassmorphism and Neumorphism keep navigation in view while lists and settings scroll. Below 360 px in height, the entire panel scrolls so every control remains reachable. In Glassmorphism, content passes behind the navigation and fades before reaching the logo. The background lights shift slightly as you scroll unless reduced motion or reduced transparency is enabled.

## Settings

Use Settings in the header to customize the sidebar name, header, accent and logo colors. Choose Default, Glassmorphism or Neumorphism. Each theme remembers its own Color mode. Follow system is the default and responds to changes while the sidebar is open. Select Light or Dark to keep that theme fixed. Reset appearance restores Follow system for all three themes. Upload a PNG, JPEG or WebP up to 2 MB. The extension scales it to a 128 px square in the current Chrome profile. Reset appearance restores all defaults without changing tags. Custom branding changes the sidebar only. Keep the existing folder path and extension ID when upgrading.

Each theme has separate Light colors and Dark colors. Change either set without leaving Follow system. Active marks the palette currently in use. Reset beside a palette affects only that set. Reset colors restores both palettes of the selected theme without changing the mode, name or logo. The logo opacity slider controls the tile behind the image. Transparent pixels in uploaded PNG or WebP images are preserved. Background, card, field, text, secondary text and link colors are independent. The previous version’s custom colors carry over to each palette. Values matching the old factory colors use the new theme defaults.

Default uses the header color directly. Glassmorphism uses it in the colored ribbons behind the navigation lens. The bar refracts that artwork at its curved edge. Its highlight follows the pointer. Customer cards use frosted panels with subtle texture. The effect never samples the Voice page. Reduced motion keeps the highlight static. Reduced transparency uses solid surfaces. Neumorphism uses it to tint the shared surface under raised and pressed buttons. The selected icon tab sinks into the surface and shows an accent dot. Lists use quieter separators. The sidebar name and uploaded logo are shared.

## Automatic repair tags

While Chrome is running, the extension checks open repairs and closed repair history even when Voice and the sidebar are closed. Open Settings → Background checks to see progress or pause future checks. A batch already in progress may finish.

MyRepairApp ticket searches require a query. Each batch reads the directory, searches by primary phone (contact phone if unavailable) and verifies each ticket’s customer ID. Customers without usable numbers are skipped. Tickets that cannot be found by that number may be missed. Each minute the scanner budgets 24 searches for the directory and six for known open repairs, oldest checks first. Each customer uses one open search and, if needed, one closed search. Checks start 1.6 seconds apart for returning customers and 3.2 seconds apart for others. This allows up to 15–30 customers per batch depending on the mix. A new pass starts about five minutes after the last batch started. Large directories, sleeping computers, slow connections and API errors can delay updates. Failed checks keep prior tags. A connection failure or rate limit delays retries by five minutes.

Choosing a saved tag in a conversation adds it immediately. Select an assigned tag to edit its color. Use Add for a new tag. A purple loading banner appears under Open repairs during ticket lookups.

The background check applies Returning Customer even when the customer has no open repair. Verified returning history is remembered by MyRepairApp ID. Subsequent checks skip closed history, so later POS corrections to that history will not be detected automatically. A manual Returning Customer label or manual assignment of a tag bound to that rule also skips history without creating a verified result. Remove the manual assignment to resume checking unverified customers. Failed history checks keep the previous assignment. Open a uniquely matched conversation to request open tickets and a closed-history check if needed. The panel repeats this check roughly every five minutes while visible. Use Refresh beside Open repairs to check immediately. The directory refresh button only updates names and numbers.

Select Settings → Background checks → Run an extra check now → Check all customers to check closed history for Returning Customer across the directory. This optional read-only pass uses the same history shortcut. Leave the panel open. Stop check ends after the current request. The pass stops on a failed open-ticket request or repeated initial history failures. It keeps completed results. Counts and filters use the last successful checks, not a continuous shop-wide feed.

Select a tag in Tags, choose Apply automatically when, then Save. Select Manual only to disable automation for that tag. Multiple labels can use the same condition. A rename keeps the selected rule. Changes apply to the last checked data immediately. Existing manual assignments remain manual. Remove an old manual assignment with × if only the rule should control it. In Customers → Edit tags, the selectable chips are manual assignments. Automatic labels appear separately.

| Default label | Condition |
| --- | --- |
| Returning Customer | At least one verified previously closed repair for the same POS ID |
| Open Repair | At least one matching open repair |
| Diagnostics, In Repair, Ready for Pickup | Matching repair or device stage |
| Waiting for Parts | Waiting stage or outstanding parts flag, unless ready for pickup |
| Order Parts, Parts Ordered | Explicit need to order or already ordered stage, respectively |
| Awaiting Approval, Waiting on Customer, Awaiting Payment | Matching stage |
| Estimate Sent, Follow Up, Warranty | Explicit stage or warranty flag where applicable |

Open tickets contribute labels together. A specific recognized ticket stage takes priority over device statuses. When the ticket is just Opened, different devices can contribute different stages. Closing a ticket clears its automatic stages unless another ticket still needs them. Unknown statuses do not infer a next step. For example, to put all waiting repairs on Order Parts, change its rule to Waiting for parts.

Returning Customer requires a past closure timestamp and a recognized closed or completed repair status. Sales, canceled, voided, returned, refunded and inactive records are excluded. A closed ticket alone does not prove payment or a successful repair. The history lookup uses the POS phone and checks the exact customer ID. A changed phone or incomplete history can affect results. A failed history request keeps the prior history tag. Failed open-ticket queries keep the prior tags.

Only rule settings, derived status categories, a check timestamp and the POS ID are retained for automatic labels. Only queued notes can trigger background writes.

## Use the sidebar

Click inside a newly loaded Voice page or use the extension toolbar button. Option+Shift+V opens Voice and the sidebar together. Chrome requires a user gesture. If another app owns this shortcut, set one at chrome://extensions/shortcuts.

- Customers supports partial name or phone searches and any, all, or untagged filters. Select a name for the primary phone or select an alternate number. Edit tags changes assignments without opening a conversation.
- Tags shows the assigned customers when you select a tag. Click a name to open an existing direct conversation. Chrome reuses a matching Voice tab in this window when available. The account index follows /u/0/, /u/1/ and similar addresses. Check Settings → Connection when using multiple accounts. Voice may not resolve a thread that has never existed. No messages are sent.
- Order Parts and Follow Up are pinned by default. The counts show customers, not tickets. Use Show as a quick tab in Tags and save to pin or unpin other tags. Starter tags are created once. You can rename, recolor or delete them. Automatic rules can coexist with manual assignments.
- An open ticket number opens a new MyRepairApp board tab. MyRepairApp uses dialogs. For this tab only the extension looks for one visible ticket button with the exact number, ignoring leading zeroes. If sign-in interrupts navigation, sign in and click the number again. If the card is filtered out, unavailable, ambiguous or takes longer than 35 seconds to appear, use the board manually. No Save or Close action is scripted. MyRepairApp may autosave when a dialog is closed.
- Open repairs are requested for an exact POS ID match and refreshed about every five minutes while visible. Shared numbers never display another customer's tickets. Ticket and device statuses are shown separately. The ticket refresh button requests current repair data.

## What is stored

The visible sidebar refreshes the directory every minute and checks for stale data when it becomes visible. The documented customer API provides a list or a single ID lookup, with no documented phone search. The extension worker requests the list and returns IDs, names and normalized phones. The panel reuses those records for up to 60 seconds between lookups. Settings → Connection → Refresh now bypasses the cache. The background worker separately reads the directory in memory for each batch. Local contacts are kept separately from these API results.

Chrome stores tag definitions, colors, pinned tags, assignments by MyRepairApp ID and Voice account index. On upgrade, existing POS tag assignments and custom colors carry forward. The previous version’s data is left untouched for rollback. Legacy demo contacts remain excluded. New local contacts require confirmation to link. New directory results are not written to disk by the extension. A temporary ticket number is associated with the new Chrome tab until consumed or closed. Use one shop per profile.

MyRepairApp writes are limited to confirmed customer creation and adding internal notes, including queued customer notes. The extension does not send messages. Voice receives a conversation navigation request when you click a name. The Voice page listener observes the first trusted click without reading message content. MyRepairApp's board script runs only on the board route and acts only on an extension-requested tab. URL and page layouts can change. Google has not confirmed the extension’s interpretation of Voice terms.

## Verification

For automation, compare a known returning customer and a first-time customer against their MyRepairApp history. Verify that a manual label survives a repair refresh. For a live check, select a known customer with an existing direct thread, assign Follow Up, open that tab, select the name, and compare an open ticket with the POS. Unassign the test tag if needed.

Vendor references: https://www.myrepairapp.com/api-docs/customers and https://www.myrepairapp.com/api-docs/checkin-ticket
