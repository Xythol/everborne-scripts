---
name: skill-announcement
description: User wants to be told whenever a skill is being invoked and which skill it is
metadata:
  type: feedback
---

Always announce skill usage at the start of the response before doing any work. Format: "Using the **<skill-name>** skill." on its own line.

**Why:** User wants visibility into when and which skills are active.

**How to apply:** Every time a Skill tool is called, prepend the announcement to the response text.
