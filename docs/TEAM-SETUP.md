# Set up a Flow team / إعداد فريق في Flow

[English](#english) · [العربية](#arabic)

<a id="english"></a>

## English

A team leader assigns cards in Flow, and they appear on each member's board. The team's cards are kept in a free **Supabase** project: a hosted database with logins. It runs in the cloud, so nothing is installed on anyone's PC.

**Only the team leader does this, once (about 5 minutes).** Members just paste the team code the leader sends them.

### 1. Make the Supabase project

1. Go to [supabase.com](https://supabase.com) and sign up (free).
2. Choose **New project**. Give it a name (e.g. *flow-team*), set a database password (keep it somewhere safe; Flow never needs it), and pick the region closest to your team. Press **Create new project** and wait a minute or two.

### 2. Add Flow's tables and rules

1. Open [`supabase/schema.sql`](../supabase/schema.sql) and copy all of it (on GitHub, use the **Copy raw file** button).
2. In your project, open **SQL Editor** in the left bar, then **New query**.
3. Paste and press **Run**. It should say *Success. No rows returned*.

This creates the team's tables and the rules the server enforces: members see only their own cards and can only move them. The leader sees and changes everything.

### 3. Let people sign in straight away

Open **Authentication** → **Sign In / Providers**. Under **User Signups**, keep **Allow new users to sign up** on, turn off **Confirm email**, and save. (In some Supabase versions the switch is in the **Email** panel on that page instead.)

If you leave it on, each person gets an email with a link the first time and must open it before Flow can sign them in.

### 4. Create the team in Flow

1. In Supabase, open **Project Settings** → **API** (it may be called **Data API** or **API Keys**). Copy:
   - the **Project URL**, like `https://abcdefgh.supabase.co`
   - the **anon** / **publishable** key. This key is public by design.
   - ⚠️ Never copy the **service_role** / **secret** key anywhere. Flow doesn't need it.
2. In Flow: **Settings → Team → Join or create a team… → Create a team**. Paste the URL and key, then enter a team name, your name, your email and a new password (8+ characters).
3. Flow shows a **team code** that starts with `FLOW-`. Send it to your team (chat, email…).

### 5. Members join

Each member installs Flow, then opens **Settings → Team → Join or create a team… → Join a team**. They paste the team code and enter their name, email and a password.

### Sign in and sign out

- **Sign out:** **Settings → Team → Sign out**. The team's cards leave this PC, but you stay in the team.
- **Sign in** (after signing out, or on another PC): **Settings → Team → Join or create a team… → Sign in**. Paste any team code from your leader (an older code works too) and enter the email and password you joined with. Your team cards come back.
- **Leaders** can sign in with the team code they sent, or open **No code? Use the project URL and key** and paste those from Supabase.

### Using it

- **Leader:** the **Team** tab shows each member's cards as *To do / In progress / Done*. To assign, type in the box at the top, e.g. `Prepare report friday 10am !1 @omar`, or pick the person from the list. Click a card to edit, reassign or delete it. Finished cards from the last week show; **Show cards finished earlier** at the bottom shows all of them. Click a member's name for their card: their cards by status, on-time rate, what's overdue and how many they finished each week.
- **Member:** assigned cards arrive in your first column with a *From ‹leader›* tag. Move them between columns and finish them, and your leader sees the progress. Alarms, subtasks and the focus timer on them stay on your PC.
- **New code:** in Team settings, **New code** stops the old code from working. People already in the team stay.
- **Removing someone:** in Team settings, **Remove** next to their name. Their team cards leave their board but stay with the team: the Team view shows them under **Unassigned**, as they were, and you click one to give it to someone else. (The same happens when a member leaves.)

### Updating a team server made with an older Flow

Flow 1.2 keeps a removed member's cards instead of deleting them, and deletions reach members at once; Flow 1.3 shares profile photos with the team. These need the newest setup script on the team server, once:
open Supabase → **SQL Editor** → **New query**, paste all of [`supabase/schema.sql`](../supabase/schema.sql) again, and press **Run**. Your team, members and cards stay as they are. Until then, Flow works as before, without sharing photos.

### Good to know

- Free Supabase projects are paused after about a week with no activity. If Flow says it can't reach the team server after a long break, open your project on supabase.com and press **Restore**.
- **To keep it awake** (optional, free): this repository has a job that pings the team server every 3 days. On GitHub, open the repository → **Settings** → **Secrets and variables** → **Actions** → **New repository secret**, and add `SUPABASE_URL` (the Project URL) and `SUPABASE_KEY` (the publishable key, never the secret one). If a ping fails, GitHub emails you. GitHub stops scheduled jobs in a repository with no changes for 60 days, and emails before it does; re-enable it from the **Actions** tab.
- **Finish notices:** the leader gets a Windows notification when a member finishes a card, including ones finished while the leader's Flow was closed (on the next start). Turn it off in Team settings.
- The team's card titles and notes, and members' names and small profile photos, are stored in your Supabase project. Members' own (non-team) cards never leave their PCs.
- Each person's sign-in is saved on their PC, encrypted by Windows.
- One Supabase project holds one team. For a second team, make a second project.
- When someone joins, Flow shows which server the team code points to. If it isn't a `….supabase.co` address, Flow warns them first.

---

<a id="arabic"></a>

<div dir="rtl">

## العربية

قائد الفريق يوزّع المهام من Flow، فتظهر في لوحة كل عضو. كروت الفريق محفوظة في مشروع **Supabase** مجاني: قاعدة بيانات على الإنترنت بتسجيل دخول. مش هتنزّل أي حاجة على أي جهاز.

**قائد الفريق بس هو اللي يعمل الخطوات دي، مرة واحدة (حوالي 5 دقايق).** الأعضاء بيلصقوا كود الفريق اللي القائد يبعتهولهم وخلاص.

### 1. اعمل مشروع Supabase

1. ادخل على [supabase.com](https://supabase.com) واعمل حساب (مجاني).
2. اختار **New project**. سمّيه (مثلاً *flow-team*)، وحط باسورد لقاعدة البيانات (احتفظ بيها، Flow مش محتاجها)، واختار أقرب منطقة لفريقك. دوس **Create new project** واستنى دقيقة أو اتنين.

### 2. ضيف جداول وقواعد Flow

1. افتح ملف [`supabase/schema.sql`](../supabase/schema.sql) وانسخه كله (في GitHub دوس زرار **Copy raw file**).
2. في المشروع افتح **SQL Editor** من الشريط الجانبي، بعدين **New query**.
3. الصق ودوس **Run**. المفروض يظهر *Success. No rows returned*.

كده اتعملت جداول الفريق والقواعد اللي السيرفر نفسه بيطبقها: العضو يشوف كروته بس ويقدر يحركها بس. القائد يشوف ويعدّل كل حاجة.

### 3. خلّي الناس تدخل على طول

افتح **Authentication** ← **Sign In / Providers**. تحت **User Signups** سيب **Allow new users to sign up** شغال، واقفل **Confirm email**، واحفظ. (في بعض نسخ Supabase الزرار ده بيكون جوه **Email** في نفس الصفحة.)

لو سبته شغال، كل واحد هيوصله إيميل فيه لينك أول مرة، ولازم يفتحه قبل ما Flow يقدر يدخّله.

### 4. اعمل الفريق من Flow

1. في Supabase افتح **Project Settings** ← **API** (ممكن يكون اسمها **Data API** أو **API Keys**) وانسخ:
   - **Project URL**، شكله كده `https://abcdefgh.supabase.co`
   - مفتاح **anon** أو **publishable**. ده مفتاح عام ومعمول عشان يتشارك.
   - ⚠️ أوعى تنسخ مفتاح **service_role** أو **secret** في أي مكان. Flow مش محتاجه.
2. في Flow: **Settings ← Team ← Join or create a team… ← Create a team**. الصق الـ URL والمفتاح، واكتب اسم الفريق واسمك وإيميلك وباسورد جديد (8 حروف أو أكتر).
3. Flow هيطلعلك **كود فريق** بيبدأ بـ `FLOW-`. ابعته لفريقك (شات، إيميل…).

### 5. الأعضاء ينضموا

كل عضو ينزّل Flow، ويفتح **Settings ← Team ← Join or create a team… ← Join a team**، ويلصق كود الفريق ويكتب اسمه وإيميله وباسورد.

### تسجيل الدخول والخروج

- **تسجيل خروج:** **Settings ← Team ← Sign out**. كروت الفريق بتتشال من الجهاز ده، بس إنت بتفضل في الفريق.
- **تسجيل دخول** (بعد الخروج، أو من جهاز تاني): **Settings ← Team ← Join or create a team… ← Sign in**. الصق أي كود فريق من القائد (حتى لو قديم) واكتب الإيميل والباسورد اللي انضميت بيهم. كروت الفريق هترجع.
- **القائد** يقدر يدخل بكود الفريق اللي بعته، أو يفتح **No code? Use the project URL and key** ويلصق الـ URL والمفتاح من Supabase.

### الاستخدام

- **القائد:** تبويب **Team** بيعرض كروت كل عضو: *To do / In progress / Done*. عشان توزّع مهمة اكتب في الخانة اللي فوق، مثلاً `Prepare report friday 10am !1 @omar`، أو اختار الشخص من القائمة. دوس على أي كارت عشان تعدّله أو تنقله لحد تاني أو تمسحه. الكروت المخلّصة في آخر أسبوع بس اللي بتظهر، و**Show cards finished earlier** تحت بيعرضها كلها. دوس على اسم أي عضو عشان تشوف الكارت بتاعه: كروته حسب الحالة، ونسبة اللي خلص في ميعاده، والمتأخر، وكام كارت خلّص كل أسبوع.
- **العضو:** الكروت بتوصلك في أول عمود وعليها *From ‹اسم القائد›*. حرّكها بين الأعمدة وخلّصها، والقائد بيشوف التقدم. المنبهات والمهام الفرعية ومؤقت التركيز عليها بتفضل على جهازك.
- **كود جديد:** من إعدادات الفريق، **New code** بيوقف الكود القديم. اللي في الفريق بيفضلوا فيه.
- **شيل حد من الفريق:** من إعدادات الفريق دوس **Remove** جنب اسمه. كروت الفريق هتتشال من لوحته، بس هتفضل مع الفريق: هتلاقيها في صفحة Team تحت **Unassigned** زي ما هي، ودوس على أي واحد عشان تديه لحد تاني. (ونفس الكلام لو العضو خرج من الفريق بنفسه.)

### تحديث سيرفر فريق اتعمل بنسخة Flow أقدم

Flow 1.2 بيحتفظ بكروت العضو اللي اتشال بدل ما يمسحها، والحذف بيوصل للأعضاء على طول، و Flow 1.3 بيشارك صور البروفايل مع الفريق. ده محتاج أحدث سكريبت إعداد على سيرفر الفريق، مرة واحدة:
افتح Supabase ← **SQL Editor** ← **New query**، الصق كل [`supabase/schema.sql`](../supabase/schema.sql) تاني، ودوس **Run**. الفريق والأعضاء والكروت هيفضلوا زي ما هم. ولحد ما تعمل كده، Flow هيشتغل زي الأول من غير مشاركة الصور.

### معلومات مهمة

- مشاريع Supabase المجانية بتتوقف لو فضلت حوالي أسبوع من غير استخدام. لو Flow قال إنه مش قادر يوصل لسيرفر الفريق بعد فترة طويلة، افتح مشروعك على supabase.com ودوس **Restore**.
- **عشان يفضل صاحي** (اختياري ومجاني): في الـ repository ده مهمة بتبعت إشارة لسيرفر الفريق كل ٣ أيام. على GitHub افتح الـ repository ← **Settings** ← **Secrets and variables** ← **Actions** ← **New repository secret**، وضيف `SUPABASE_URL` (الـ Project URL) و `SUPABASE_KEY` (المفتاح الـ publishable، عمره ما يكون الـ secret). لو الإشارة فشلت GitHub هيبعتلك إيميل. GitHub بيوقف المهام دي لو الـ repository فضل ٦٠ يوم من غير تغيير، وبيبعت إيميل قبلها؛ تقدر ترجّعها من تبويب **Actions**.
- **إشعار للقائد:** القائد بيجيله إشعار من ويندوز لما عضو يخلّص كارت، حتى لو Flow كان مقفول وقتها (هيوصله أول ما يفتحه). تقدر تقفله من إعدادات الفريق.
- عناوين وملاحظات كروت الفريق، وأسماء الأعضاء وصورهم الصغيرة، متخزنة في مشروع Supabase بتاعك. كروت الأعضاء الشخصية (مش كروت الفريق) عمرها ما بتخرج من أجهزتهم.
- تسجيل دخول كل واحد متخزن على جهازه ومتشفّر بتشفير ويندوز.
- كل مشروع Supabase فيه فريق واحد بس. لو عايز فريق تاني، اعمل مشروع تاني.
- لما حد ينضم، Flow بيوريه السيرفر اللي كود الفريق بيشاور عليه. لو مش عنوان `….supabase.co`، Flow بينبهه الأول.

</div>
