# Personal Portfolio — GitHub Pages Edition

This folder is ready to upload directly to **GitHub Pages** — 100% free hosting, no server required, zero backend errors.

It gives you **two separate links**:
- **Public portfolio link (share with anyone):** `https://YOUR_USERNAME.github.io/YOUR_REPO/`
- **Private admin link (for you to edit anytime):** `https://YOUR_USERNAME.github.io/YOUR_REPO/admin.html`

> Nobody else can edit your site even if they visit `admin.html`, because every change requires your private GitHub Fine-Grained Personal Access Token.

---

## Step 1: Upload these files to a new GitHub repository

1. Sign in to [github.com](https://github.com) and click **New repository**.
2. Name it e.g. `portfolio` (set visibility to **Public** — required for free GitHub Pages).
3. Click **uploading an existing file** on the empty repo page.
4. Drag & drop **everything inside** the `github_pages/` folder (NOT the outer `github_pages` folder itself!):
   - `index.html`, `style.css`, `app.js`
   - `admin.html`, `admin.css`, `admin.js`
   - `.nojekyll`
   - `data/` folder (containing `portfolio.json`)
   - `uploads/` folder (containing your photo and resume)
5. Click **Commit changes**.

*(Tip: Do **NOT** upload your `.env` file or `portfolio_app/node_modules/`.)*

## Step 2: Turn on GitHub Pages

1. In your GitHub repo, open **Settings → Pages**.
2. Under **Build and deployment → Source**, choose **Deploy from a branch**.
3. Select branch **`main`** and folder **`/ (root)`**, then click **Save**.
4. Wait ~1 minute and refresh. Your live links will appear:
   - Public site: `https://YOUR_USERNAME.github.io/YOUR_REPO/`
   - Admin editor: `https://YOUR_USERNAME.github.io/YOUR_REPO/admin.html`

## Step 3: Create your private Admin Token (one-time)

1. Go to GitHub → **Settings → Developer settings → Personal access tokens → Fine-grained tokens → Generate new token**.
2. Name it `Portfolio Admin`.
3. Under **Repository access**, select **Only select repositories** → pick your `portfolio` repo.
4. Under **Repository permissions → Contents**, set to **Read and write**.
5. Click **Generate token** and copy it somewhere safe (GitHub only shows it once).

## Step 4: Edit your portfolio anytime online

1. Open `https://YOUR_USERNAME.github.io/YOUR_REPO/admin.html`.
2. Your GitHub username and repo name auto-fill. Paste your Fine-Grained Token and click **Connect & Sign In**.
3. Edit any section (Profile, Experience, Projects, Skills, Education with Percentage/CGPA, Contact, Photo, or Resume).
4. Click **Save & Publish** — your changes commit directly to GitHub, and your live public link updates automatically within ~30–60 seconds.
