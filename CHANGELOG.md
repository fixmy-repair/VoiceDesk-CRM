# VoiceDesk CRM changelog

This changelog starts with the v0.23.7 release milestone. It follows [Keep a Changelog 1.1.0](https://keepachangelog.com/en/1.1.0/). VoiceDesk uses three-part version numbers without a formal Semantic Versioning commitment.

## Unreleased

<!-- Add user-visible changes here as they land. Use only relevant headings in this order: Added, Changed, Deprecated, Removed, Fixed, Security. At release, move the entries under a new "## X.Y.Z - YYYY-MM-DD" heading immediately below Unreleased. Match the manifest version, keep the newest release first, and include this file in the release archive. -->

## 0.23.7 - 2026-12-28

**Release milestone** · VoiceDesk brings MyRepairApp customer details, repair status and follow-up work into the Google Voice sidebar. This first entry summarizes the features available at the milestone.

### Added

- **Customer matching.** Open a direct conversation to find a customer by primary or alternate phone number. Shared numbers require review.
- **Local contacts.** Save an unknown caller, add notes and tags, then choose when to create or link a MyRepairApp customer.
- **Follow-up lists.** Search customers, filter by color-coded tags and pin shortcuts such as Order Parts and Follow Up.
- **Automatic tags.** Background checks update repair status tags and flag returning customers based on repair history.
- **Repair tickets.** See open repairs and device statuses, then open a ticket in MyRepairApp from its number.
- **Internal notes.** Edit or delete unsent notes, keep them private or queue them for the next eligible repair. VoiceDesk verifies transferred notes and keeps them off invoices.
- **Settings.** Customize the logo, colors and theme. Choose light, dark or system mode, protect the API key with a passphrase and back up contacts, tags and notes to a private folder.
- **Experimental features.** Opt in to customer names and tags in the Voice conversation list or hide the idle dialer in Messages. Both start off.

### Changed

- Customer, tag and note confirmations now appear as dismissible four-second notifications. Errors stay visible for review.
