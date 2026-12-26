# Flow: a to-do board for Windows

[![Tests](https://github.com/ashohdy/flow-todo/actions/workflows/tests.yml/badge.svg)](https://github.com/ashohdy/flow-todo/actions/workflows/tests.yml)
[![License: MIT](https://img.shields.io/badge/license-MIT-blue.svg)](LICENSE)

A free, open-source to-do board with a floating pin. Type tasks the way you say them, in **Arabic or English**, and Flow fills in the date, time, project and priority.

> `اتصل بسارة بكرة الساعة ٥ #شغل !1` · `Call Sara tomorrow 5pm #work !1`

Your own cards stay on your PC, with no account. Small teams can share cards through a free server they control.

**[العربية](#بالعربي) · [English](#english) · [Demo video](docs/demo/flow-demo.mp4) · [Changelog](CHANGELOG.md) · [Contributing](CONTRIBUTING.md)**

![Flow board](docs/screenshots/board.png)

---

<div dir="rtl">

## بالعربي

Flow برنامج مهام لـ Windows. مهامك بتكون على شكل كروت على بورد، وفيه زرار عائم صغير (الـ pin) على طرف الشاشة، بيوريك مهام النهارده ويفكّرك بمواعيدك.

### التحميل

1. ادخل صفحة **[Releases](https://github.com/ashohdy/flow-todo/releases/latest)**.
2. تحت **Assets** دوس على **`Flow-Setup-….exe`** عشان يتحمّل (حوالي 117 ميجا).

**المطلوب:** Windows 10 أو 11 (64-bit). مش محتاج تثبّت أي حاجة تانية.

### التثبيت

1. افتح الملف اللي حمّلته.
2. لو ظهرت رسالة **"Windows protected your PC"**: دوس على **More info** وبعدين **Run anyway**. الرسالة دي بتظهر لأن البرنامج مش موقّع بشهادة مدفوعة، مش لأن فيه مشكلة.
3. كمّل خطوات التثبيت. مش محتاج صلاحيات Admin، وتقدر تغيّر مكان التثبيت.
4. Flow هيفتح لوحده بعد التثبيت، وهيبقى ليه أيقونة على سطح المكتب وفي قائمة Start.

**التحديثات:** من نسخة 1.2.0، Flow بينزّل أي نسخة جديدة لوحده في الخلفية، وبيسطّبها لما تقفله. تقدر تشوف الحالة أو تعمل **Restart to update** من **Settings ← Updates**.

### الاستخدام

**إضافة مهمة:** اكتب في الخانة اللي فوق البورد بكلامك العادي، وFlow هيفهم التاريخ والوقت والمشروع والأولوية لوحده:

| تكتب | Flow يفهم |
|---|---|
| `بكرة`، `النهارده`، `tomorrow`، `friday`، `dec 12` | تاريخ |
| `الساعة ٥`، `5pm`، `18:30` | وقت، وبيفكّرك وقتها |
| `#شغل` أو `#work` | مشروع |
| `!1` `!2` `!3` | أولوية: عالية / متوسطة / منخفضة |
| `كل يوم`، `كل يوم أحد`، `every day`، `every monday`، `weekdays` | مهمة بتتكرر |

مثال: `اتصل بسارة بكرة الساعة ٥ #شغل !1`

![Quick add](docs/screenshots/quickadd.png)

**البورد:**
- اسحب الكارت من عمود لعمود. لما ترميه في **Done** بيتعلّم إنه خلص.
- دوس على أي كارت عشان تفتح تفاصيله: مهام فرعية، وملاحظات، ومدة متوقعة، وتايمر تركيز.
- تقدر تضيف أعمدة جديدة بزرار **+** اللي في آخر البورد. وكل عمود ليه قايمة **•••** فيها: تغيير الاسم، واللون، وحد أقصى للكروت.
- فوق البورد فيه طرق عرض تانية:
  - **Week:** الأسبوع، وتقدر تسحب الكارت ليوم معيّن.
  - **Focus:** التايمر ومهام النهارده.
  - **Stats:** إحصائياتك وأيام الإنجاز المتتالية.
  - **Archive:** الكروت القديمة.

**الزرار العائم (الـ pin) على طرف الشاشة:**
- **وقّف الماوس عليه:** يوريك مهام النهارده، وتقدر تعلّم عليها إنها خلصت من غير ما تفتح البرنامج.
- **دوسة:** تفتح Flow أو تخفيه.
- **اسحبه:** تحطه في أي مكان على حافة الشاشة.
- **كليك يمين:** يخفيه ساعة، أو يشغّل Flow مع Windows، أو يقفل البرنامج.
- لما ييجي ميعاد مهمة، الزرار بينوّر برتقالي ويظهر كارت فيه: تمّت / أجّل ١٠ دقايق / افتح.

**الإضافة السريعة من أي مكان:** `Ctrl+Alt+Space`. لو فيه برنامج تاني ماسك الاختصار ده، Flow بيستخدم `Ctrl+Alt+N`. تقدر تشوف الاختصار المستخدم في Settings.

**قفل البرنامج:** علامة X بتخفي الشاشة بس، وFlow بيفضل شغال في الـ pin وفي الأيقونة اللي جنب الساعة. عشان تقفله خالص: كليك يمين على أيقونته ← **Quit Flow**.

**اختصارات الكيبورد:** دوس `?` جوه البرنامج عشان تشوفها كلها.

### المنبهات

- **فكّرني قبلها:** افتح الكارت، وتحت **Reminders** اختار إمتى يفكّرك: في الميعاد، أو قبله بـ ٥ دقايق، أو ١٥ دقيقة، أو ساعة، أو يوم. لازم الكارت يكون ليه وقت.
- **منبه في وقت معيّن:** في نفس المكان اختار يوم وساعة ودوس **Add alarm**. تقدر تحط أكتر من منبه للكارت الواحد.
- **منبهات يومية:** دوس على الجرس 🔔 اللي فوق ← **Add routine alarm**. اكتب اسمه ووقته واختار الأيام، زي "اجتماع الصبح ٩:٣٠ من الأحد للخميس".
- نفس الجرس بيوريك المنبهات الجاية في الـ ٧ أيام الجايين.
- لما المنبه يرن، الـ pin بيظهر كارت فيه: تمّت / أجّل ١٠ دقايق / افتح.

### الفريق

قائد الفريق يوزّع المهام من Flow، فتظهر في لوحة كل عضو، والقائد يشوف كل واحد وصل لفين.

- **القائد** بيعمل سيرفر مجاني للفريق مرة واحدة، على الإنترنت ومن غير ما ينزّل حاجة. الخطوات في [دليل إعداد الفريق](docs/TEAM-SETUP.md#arabic) (حوالي ٥ دقايق). بعدها يبعت **كود الفريق** للأعضاء.
- **العضو:** **Settings ← Team ← Join a team**، يلصق الكود ويكتب اسمه وإيميله وباسورد.
- **تسجيل الخروج والدخول:** **Settings ← Team ← Sign out** بيشيل كروت الفريق من الجهاز وإنت فاضل في الفريق. ترجع بـ **Sign in** بالكود وإيميلك والباسورد.
- **توزيع مهمة:** القائد يفتح تبويب **Team** ويكتب مثلاً `Prepare report friday 10am !1 @omar`.
- **عند العضو:** الكارت بيوصل في أول عمود وعليه اسم القائد. العضو يحرّكه ويخلّصه بس، والقائد هو اللي يعدّل العنوان والميعاد والأولوية أو يمسحه.
- **كارت العضو:** في تبويب **Team** دوس على اسم أي عضو، هيظهرلك كروته (To do / In progress / Done)، ونسبة الكروت اللي خلصت في ميعادها، والمتأخر، وكام كارت خلّص كل أسبوع.
- **إشعار للقائد:** لما عضو يخلّص كارت، القائد بيجيله إشعار من ويندوز. تقدر تقفله من إعدادات الفريق (**Tell me when someone finishes a card**).

### البروفايل

دوس على الدايرة اللي فوق على اليمين. هتلاقي اسمك وصورتك وإحصائياتك: كام كارت خلّصت، والأيام المتتالية، ووقت التركيز في الشهر، وأكتر يوم بتشتغل فيه. من **Edit** تغيّر اسمك أو تحط صورة. لو إنت في فريق، فريقك بيشوف اسمك وصورتك (نسخة صغيرة منها على سيرفر الفريق).

### بياناتك

- كروتك محفوظة على جهازك بس، في `%APPDATA%\Flow`، ومفيش أي حاجة بتتبعت على الإنترنت، غير كروت الفريق لو انضميت لفريق (دي بتتخزن على سيرفر فريقك).
- Flow بيعمل نسخة احتياطية كل يوم، وبيحتفظ بآخر 14 يوم.
- **لو عايز نفس الكروت على جهازين:** من **Settings ← Your cards ← Change folder…** اختار فولدر جوه OneDrive أو Dropbox، واختار نفس الفولدر على الجهاز التاني. استخدم جهاز واحد في المرة.
- تقدر كمان تعمل **Export** وتحفظ الكروت في ملف، وتعمل **Import** عشان ترجّعها.

### إزالة البرنامج

من **Settings ← Apps** دوّر على **Flow** ودوس **Uninstall**. كروتك بتفضل محفوظة في `%APPDATA%\Flow` لو حبيت ترجّع البرنامج تاني.

</div>

---

## English

Flow is a to-do app for Windows. Your tasks are cards on a kanban board, and a small floating button (the pin) sits on the edge of your screen. The pin shows what's due today and reminds you on time.

### Download

1. Go to **[Releases](https://github.com/ashohdy/flow-todo/releases/latest)**.
2. Under **Assets**, click **`Flow-Setup-….exe`** (about 117 MB).

**Requirements:** Windows 10 or 11 (64-bit). Nothing else to install.

### Install

1. Open the file you downloaded.
2. If Windows shows **"Windows protected your PC"**, click **More info**, then **Run anyway**. You see this because the installer isn't signed with a paid certificate.
3. Follow the setup. It installs for your user only, so no admin is needed, and you can change the install folder.
4. Flow starts when setup finishes. It also gets a desktop and Start menu shortcut.

**Updates:** from 1.2.0, Flow downloads new versions by itself in the background and installs them when you quit it. **Settings → Updates** shows where it is and has **Restart to update**.

### Use it

**Add a card** by typing naturally in the box at the top:

| You type | Flow understands |
|---|---|
| `today`, `tomorrow`, `friday`, `next week`, `dec 12`, `بكرة` | Due date |
| `5pm`, `18:30`, `الساعة ٥` | Time, with a reminder |
| `#work` | Project |
| `!1` `!2` `!3` | High / medium / low priority |
| `every day`, `every monday`, `weekdays`, `every month`, `كل يوم أحد` | Repeats |

Example: `Call Sara tomorrow 5pm #work !1`

**The board:**
- Drag cards between columns. Dropping a card in **Done** finishes it.
- Click a card to open its details: subtasks, notes with clickable links, a time estimate, and a focus timer.
- Add your own columns with **+**. Each column's **•••** menu renames it, recolours it or sets a card limit.
- Other views:
  - **Week:** drag a card onto a day to schedule it.
  - **Focus:** your timer and today's work.
  - **Stats:** your progress and streaks.
  - **Archive:** cleared cards.

**The floating pin** on the screen edge:
- **Hover:** shows today's cards, and you can tick them off right there.
- **Click:** opens or hides Flow.
- **Drag:** moves it to anywhere on the screen edge.
- **Right-click:** hide it for an hour, start Flow with Windows, or quit.
- When a card is due, the pin turns amber and shows Done / Snooze 10 min / Open.

**Quick add from anywhere:** `Ctrl+Alt+Space`. If another app already uses that, Flow uses `Ctrl+Alt+N`. Settings shows which one is active.

**Closing:** the window's X only hides the board. Flow keeps running in the pin and the tray. To exit, right-click the tray icon and choose **Quit Flow**.

**Keyboard:** press `?` in Flow for all shortcuts.

### Alarms

- **Remind me before:** open a card and, under **Reminders**, pick when to be reminded: at the due time, or 5 min, 15 min, 1 hour or 1 day before. The card needs a due time.
- **Alarm at an exact time:** in the same place, pick a date and time and press **Add alarm**. A card can have several.
- **Daily routine alarms:** click the bell 🔔 at the top → **Add routine alarm**. Set a name, a time and the days, e.g. "Stand-up 9:30, Sunday to Thursday".
- The same bell lists what's coming up in the next 7 days.
- When an alarm goes off, the pin shows Done / Snooze 10 min / Open.

### Teams

A team leader assigns cards in Flow. They appear on each member's board, and the leader sees everyone's progress.

- **The leader** sets up a free team server once, online, with nothing to install. Follow the [team setup guide](docs/TEAM-SETUP.md) (about 5 minutes), then send the **team code** to the team.
- **Members:** **Settings → Team → Join a team**, paste the code, and enter a name, email and password.
- **Sign out and in:** **Settings → Team → Sign out** takes the team's cards off this PC while you stay in the team. **Sign in** with the code, your email and password brings them back, on this PC or another.
- **Member cards:** in the **Team** view, click a member's name to see their cards by status, how many were finished on time, what's overdue and how many they finished each week.
- **Finish notices:** the leader gets a Windows notification when a member finishes a card. Turn it off in Team settings (**Tell me when someone finishes a card**).
- **Assigning:** the leader opens the **Team** tab and types e.g. `Prepare report friday 10am !1 @omar`.
- **On the member's board:** the card arrives in the first column, tagged with the leader's name. Members move and finish it. Only the leader changes its title, date or priority, or deletes it.

### Profile

Click the round button at the top right for your name, photo and stats: cards finished, your streak, focus time this month and your busiest day. **Edit** changes your name or adds a photo. In a team, your team sees your name and photo (a small copy is kept on the team server).

### Your data

- Cards are stored only on your PC, in `%APPDATA%\Flow`. Nothing is sent anywhere, except team cards if you join a team (they live on your team's own server).
- Flow keeps a backup for each of the last 14 days.
- **Same cards on two PCs:** in **Settings → Your cards → Change folder…**, choose a OneDrive or Dropbox folder, then choose the same folder on the other PC. Use one PC at a time.
- **Export** and **Import** in Settings save your cards to a file and load them back.

### Uninstall

In **Windows Settings → Apps**, find **Flow** and click **Uninstall**. Your cards stay in `%APPDATA%\Flow` in case you reinstall.

---

## For developers

| Folder | What's in it |
|---|---|
| [`flow-desktop/`](flow-desktop/) | The Windows program (Electron). Build steps are in its [README](flow-desktop/README.md). |
| [`Flow/`](Flow/) | The first version: one HTML file plus a PowerShell helper for the pin. |
| [`supabase/`](supabase/) | The team server's tables and rules ([setup guide](docs/TEAM-SETUP.md)). |
| [`DESIGN.md`](DESIGN.md) | The full design spec. |

```powershell
cd flow-desktop
npm install
npm start        # run from source
npm test         # tests (data, parser, team sync, team server rules)
npm run e2e      # drive the real app
npm run e2e:team # two copies of Flow as leader and member
npm run dist     # build the installer into flow-desktop/dist/
```

## Contributing

Bug reports, Arabic phrases Flow gets wrong, and code are all welcome, in Arabic or English. Start with [CONTRIBUTING.md](CONTRIBUTING.md). To report a security problem, see [SECURITY.md](SECURITY.md).

## License

Flow is open source under the [MIT License](LICENSE).
