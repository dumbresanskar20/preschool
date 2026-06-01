# 🌈 Rainbow Preschool

> A premium, full-stack early childhood education platform built for **Rainbow Preschool** (under Bunnyland Preschool). Designed with a warm, playful-professional visual identity and fully powered by a modern Node.js/Express backend with MongoDB.

---

## 🚀 Key Features

*   **Tactile & Playful UI:** Clean, responsive, asymmetrical layout that prioritizes parent engagement, built following specialized preschool accessibility and design guidelines.
*   **Admissions & Enquiry Pipeline:** Interactive registration system notifying administration of new potential enrollments.
*   **Dynamic Program Cards:** Renders classroom groups (`Playgroup`, `Nursery`, `Kindergarten`) directly from the database.
*   **Interactive Review & Story Engine:** Lets parents submit testimonials and ratings, with an admin moderation dashboard.
*   **Robust Admin Control Panel:** Seamless interface (`/admin`) for teachers/administrators to manage program details, review approvals, announcements, and asset uploads.
*   **Auto-Wake Render Service:** Optimized with a two-way ping utility that automatically wakes the Render free-tier instance on visitor land and self-pings periodically to prevent idle timeout.

---

## 🛠️ Tech Stack

*   **Frontend:** HTML5, Tailwind CSS, Vanilla JavaScript (DOM manipulation & Fetch API), Material Symbols.
*   **Backend:** Node.js, Express.js.
*   **Database:** MongoDB via Mongoose.
*   **Integrations:** Nodemailer (SMTP email generation), Multer (file uploads).

---

## 📂 Project Structure

```text
preschool/
├── backend/                  # Node.js/Express Backend
│   ├── config/               # Database and connector configurations
│   ├── controllers/          # Business logic for requests
│   ├── middleware/           # Security and admin token validation
│   ├── models/               # Mongoose MongoDB schemas
│   ├── routes/               # API endpoints
│   ├── scripts/              # Database seeder scripts (seedPrograms, approveReviews)
│   ├── server.js             # Main server entrypoint
│   └── package.json          # Node dependencies
│
├── frontend/                 # Client-side Static Web Assets
│   ├── assets/               # Local images, illustrations, and logos
│   ├── scripts/              # Frontend API layers, animations, and chatbot scripts
│   ├── styles/               # Main CSS styles and keyframe animations
│   ├── uploads/              # Administrator uploaded assets
│   ├── index.html            # Landing / Hero page
│   ├── gallery.html          # Interactive media gallery
│   └── admin.html            # Admin control dashboard
│
└── DESIGN.md                 # Visual guidelines, color system, and layout policies
```

---

## ⚙️ Local Installation & Setup

Follow these steps to run the application on your computer:

### 1. Prerequisites
Ensure you have the following software installed on your system:
*   [Node.js](https://nodejs.org/) (Version 18.x or higher recommended)
*   [MongoDB](https://www.mongodb.com/) (either a local community server or a free [MongoDB Atlas Cloud Cluster](https://www.mongodb.com/products/platform/atlas-database))
*   A Gmail account (or transactional SMTP provider like Brevo) for contact notifications.

---

### 2. Set Up the Environment Variables
Before running the backend, you must create a `.env` configuration file to store application settings securely.

1. Navigate to the `backend/` directory.
2. Duplicate the `.env.example` file and rename it to `.env`:
   ```bash
   cp .env.example .env
   ```
3. Populate the `.env` variables using the guide below.

#### 💡 How to Get the Environment Data

| Environment Variable | Description & Purpose | How to Retrieve/Generate Value |
| :--- | :--- | :--- |
| `PORT` | The port your backend server runs on. | Set to `5000` (default) or any free local port. |
| `NODE_ENV` | Sets the application's runtime mode. | Set to `development` for local testing, or `production` when deployed. |
| `MONGO_URI` | Connection URI for the MongoDB Database. | **Atlas Cloud:** Sign up at MongoDB Atlas, create a cluster, click **Connect** -> **Drivers**, copy the string, and replace `<username>` and `<password>` with your database user credentials.<br>**Local:** `mongodb://localhost:27017/preschool` |
| `SESSION_SECRET` | Used for cookie hashing and session validation. | Enter a long, random secure string (e.g. `c0326a27e7d6cf120f2...`). You can generate one via terminal with `node -e "console.log(require('crypto').randomBytes(32).toString('hex'))"`. |
| `ADMIN_USERNAME` | Admin login identifier. | Set a custom string that you will use to log into the `/admin` portal (e.g. `admin_rainbow`). |
| `ADMIN_PASSWORD` | Admin secure credential. | Set a secure custom password of your choice. |
| `EMAIL_USER` | Gmail address used by the server to send enquiry notices. | Your organization's Gmail address (e.g. `school@gmail.com`). |
| `EMAIL_PASS` | Secure App Password for the Gmail sender account. | **Do NOT use your actual account password.**<br>1. Go to your [Google Account Settings](https://myaccount.google.com/).<br>2. Enable **2-Step Verification** under Security.<br>3. Search for **App Passwords**.<br>4. Generate a new app password for "Other", call it e.g. `Preschool Server`, and copy the 16-character code into this field. |
| `BREVO_API_KEY` | Optional transactional mail delivery API. | Sign up at [Brevo.com](https://www.brevo.com/), go to **SMTP & API** on your dashboard, generate a new SMTP key, and copy it here. |

---

### 3. Install Dependencies
Navigate to the `backend/` directory and install the required npm packages:

```bash
cd backend
npm install
```

---

### 4. Seed the Database
To populate your MongoDB cluster with default program listings (Playgroup, Nursery, Kindergarten) so they render correctly on the website, run the seeder script:

```bash
npm run seed
# or manually:
node scripts/seedPrograms.js
```

---

### 5. Running the Application
You can launch the full-stack system in development mode or production mode.

#### Development Mode (With Nodemon auto-reload)
```bash
npm run dev
```

#### Production Mode
```bash
npm start
```

Upon successful startup, your terminal will log:
```text
🚀 Server running on http://localhost:5000
🔑 Admin panel  → http://localhost:5000/admin
📧 Email service is configured and ready.
```

Open your browser and navigate to **`http://localhost:5000`** to view the application.

---

## ⚡ Render Deployed Keep-Alive Configuration

Because Render's Free Tier web services spin down after **15 minutes** of inactivity, this project is built with a dual keep-alive mechanism:

1. **Frontend Pre-Wake:** As soon as a user visits the homepage, `scripts/api.js` automatically fires a background fetch request to `/api/ping` to trigger an early container startup.
2. **Backend Periodic Self-Ping:** Once running on Render (`process.env.RENDER` is active), the backend pings its own `/api/ping` endpoint every **10 minutes** to refresh the inactivity timer.

### Ensure Permanent Uptime (Third-Party Ping)
To prevent the initial spin-down delay for your first visitors entirely, register the server's endpoint with a free external scheduler:

1. Copy your application ping URL:
   `https://<your-render-subdomain>.onrender.com/api/ping`
2. Go to [Cron-Job.org](https://cron-job.org/) (100% free).
3. Create a new cron job pointing to your ping URL and schedule it to run **every 10 minutes**.
