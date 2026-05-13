import { initializeApp } from 'firebase/app';
import { getAuth } from 'firebase/auth';
import { getFirestore } from 'firebase/firestore';

const firebaseConfig = {
  apiKey: 'AIzaSyB9D4Q4IZVhZh9Bd8-wEty87cb1lkGTYy8',
  authDomain: 'aiu-attend.firebaseapp.com',
  projectId: 'aiu-attend',
  storageBucket: 'aiu-attend.firebasestorage.app',
  messagingSenderId: '25771749705',
  appId: '1:25771749705:web:76d6db1025d0098ea7aa98'
};

const app = initializeApp(firebaseConfig);
const db = getFirestore(app);
const auth = getAuth(app);

export { app, db, auth };