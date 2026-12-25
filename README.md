# Setup
1. console.firebase.google.com: create a project.
2. Authentication > Sign-in method: enable Google.
3. Firestore Database: create it, open Rules, paste firestore.rules (put your admin Gmail in it), Publish.
4. Project settings > Your apps > Web: copy the config into public/config.js and set ADMIN_EMAIL.
5. platform.claude.com: create an API key, add credit and set a monthly spend limit.
6. Upload this folder to GitHub, then import it in vercel.com (Framework: Other, Output directory: public).
7. Vercel > Settings > Environment Variables: ANTHROPIC_API_KEY, FIREBASE_API_KEY, FIREBASE_PROJECT_ID. Redeploy.
8. Firebase > Authentication > Settings > Authorized domains: add your vercel.app domain.

Never put the Anthropic key in any file inside public/.
Anyone with a Google account can sign up and use your API credit. There is no per-user daily limit.
