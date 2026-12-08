# Flow: a to-do board for Windows

**[العربية](#بالعربي) · [English](#english)**

![Flow board](docs/screenshots/board.png)

---

<div dir="rtl">

## بالعربي

Flow برنامج مهام لـ Windows. مهامك بتكون على شكل كروت على بورد، وفيه زرار عائم صغير (الـ pin) على طرف الشاشة، بيوريك مهام النهارده ويفكّرك بمواعيدك.

### التحميل

1. ادخل صفحة **[Releases](https://github.com/ashohdy/flow-todo/releases/latest)**.
2. تحت **Assets** دوس على **`Flow-Setup-1.0.0.exe`** عشان يتحمّل (حوالي 116 ميجا).

**المطلوب:** Windows 10 أو 11 (64-bit). مش محتاج تثبّت أي حاجة تانية.

### التثبيت

1. افتح الملف اللي حمّلته.
2. لو ظهرت رسالة **"Windows protected your PC"**: دوس على **More info** وبعدين **Run anyway**. الرسالة دي بتظهر لأن البرنامج مش موقّع بشهادة مدفوعة، مش لأن فيه مشكلة.
3. كمّل خطوات التثبيت. مش محتاج صلاحيات Admin، وتقدر تغيّر مكان التثبيت.
4. Flow هيفتح لوحده بعد التثبيت، وهيبقى ليه أيقونة على سطح المكتب وفي قائمة Start.

### الاستخدام

**إضافة مهمة:** اكتب في الخانة اللي فوق البورد بكلامك العادي، وFlow هيفهم التاريخ والوقت والمشروع والأولوية لوحده:

| تكتب | Flow يفهم |
|---|---|
| `بكرة`، `النهارده`، `tomorrow`، `friday`، `dec 12` | تاريخ |
| `الساعة ٥`، `5pm`، `18:30` | وقت، وبيفكّرك وقتها |
| `#شغل` أو `#work` | مشروع |
| `!1` `!2` `!3` | أولوية: عالية / متوسطة / منخفضة |
| `every day`، `every monday`، `weekdays` | مهمة بتتكرر |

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

### بياناتك

- كروتك محفوظة على جهازك بس، في `%APPDATA%\Flow`، ومفيش أي حاجة بتتبعت على الإنترنت.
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
2. Under **Assets**, click **`Flow-Setup-1.0.0.exe`** (about 116 MB).

**Requirements:** Windows 10 or 11 (64-bit). Nothing else to install.

### Install

1. Open the file you downloaded.
2. If Windows shows **"Windows protected your PC"**, click **More info**, then **Run anyway**. You see this because the installer isn't signed with a paid certificate.
3. Follow the setup. It installs for your user only, so no admin is needed, and you can change the install folder.
4. Flow starts when setup finishes. It also gets a desktop and Start menu shortcut.

### Use it

**Add a card** by typing naturally in the box at the top:

| You type | Flow understands |
|---|---|
| `today`, `tomorrow`, `friday`, `next week`, `dec 12`, `بكرة` | Due date |
| `5pm`, `18:30`, `الساعة ٥` | Time, with a reminder |
| `#work` | Project |
| `!1` `!2` `!3` | High / medium / low priority |
| `every day`, `every monday`, `weekdays`, `every month` | Repeats |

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

### Your data

- Cards are stored only on your PC, in `%APPDATA%\Flow`. Nothing is sent anywhere.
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
| [`DESIGN.md`](DESIGN.md) | The full design spec. |

```powershell
cd flow-desktop
npm install
npm start        # run from source
npm test         # tests
npm run dist     # build the installer into flow-desktop/dist/
```
