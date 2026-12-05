# Bring your Apple Health workouts into Bloom (Ladder included)

A website can't read Apple Health, so a Shortcut on your iPhone sends your workouts to Bloom once a day.
Setup takes about 5 minutes, once.

1. In Bloom, go to **Settings → Apple Health** and tap **Make import key**. Keep that page open: the key shows only once.
2. On your iPhone, open **Shortcuts → Automation → ＋ → Time of Day**. Pick an evening time, **Daily**, and **Run Immediately**.
3. Add **Find Health Samples**: Type **Workouts**, Start Date **is in the last 2 days**.
4. Add **Repeat with Each** over those samples. Inside it, add two **Format Date** actions: one for the Repeat Item's **Start Date** and one for its **End Date**, both set to **ISO 8601** with the time included.
5. Still inside the repeat, add **Get Contents of URL**:
   - URL: `https://<your Bloom address>/api/body/health-import` (Settings has a Copy address button)
   - Method: **POST**
   - Header: **Authorization** = `Bearer <your key>` (Settings has a copy button for this too)
   - Request Body: **JSON**, with text fields `type` = the workout type, `start` = the first formatted date, `end` = the second. If Shortcuts offers active energy, add `kcal` too.
6. Tap the play button once. Settings → Apple Health should then say "Working. Last sent …".

Good to know:
- The key can only add workouts. It can't read anything from Bloom. If it ever leaks, tap **Make a new key** and the old one stops working.
- Sending the same days again never doubles a workout. A session that Oura or a quick log already has gets merged into one.
- Strength, functional strength, yoga, hiking, running and cycling are recognized. Anything else comes in as "Other", which adds to calories burned but doesn't tick off a goal. If a Ladder session shows up as Other, tell me the name Apple Health gives it.
- Apps like Health Auto Export can send the same data instead of a Shortcut. Bloom reads their JSON format too.
