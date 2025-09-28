const express = require('express');
const admin = require('firebase-admin');
const cors = require('cors');
const bodyParser = require('body-parser');
require('dotenv').config();

const app = express();

// Middleware
app.use(cors());
app.use(bodyParser.json());

// Initialize Firebase Admin
try {
  admin.initializeApp({
    credential: admin.credential.cert('./notification-96949-firebase-adminsdk-fbsvc-9e3200fab2.json'),
    databaseURL: `https://${process.env.FIREBASE_PROJECT_ID}.firebaseio.com`
  });
  console.log('✅ Firebase Admin initialized successfully');
} catch (error) {
  console.error('❌ Failed to initialize Firebase Admin:', error);
}

// Utility function to send notification
async function sendNotification(fcmToken, title, body, data = {}) {
  try {
    const message = {
      token: fcmToken,
      notification: {
        title: title,
        body: body,
      },
      data: data,
      android: {
        priority: 'high',
      },
      apns: {
        payload: {
          aps: {
            sound: 'default',
          }
        }
      }
    };

    const response = await admin.messaging().send(message);
    console.log('✅ Notification sent successfully');
    return { success: true, messageId: response };
  } catch (error) {
    console.error('❌ Error sending notification:', error);
    return { success: false, error: error.message };
  }
}

// Routes

// Health check
app.get('/', (req, res) => {
  res.json({ 
    message: 'FCM Notification API is running!',
    timestamp: new Date().toISOString()
  });
});

// 1. Send notification using FCM token directly
app.post('/send-to-token', async (req, res) => {
  try {
    const { token, title, body, data } = req.body;

    if (!token || !title || !body) {
      return res.status(400).json({
        success: false,
        error: 'Missing required fields: token, title, body'
      });
    }

    const result = await sendNotification(token, title, body, data);
    
    if (result.success) {
      res.json({
        success: true,
        message: 'Notification sent successfully to token',
        messageId: result.messageId
      });
    } else {
      res.status(500).json({
        success: false,
        error: result.error
      });
    }
  } catch (error) {
    console.error('❌ Error in /send-to-token:', error);
    res.status(500).json({
      success: false,
      error: 'Internal server error'
    });
  }
});

// 2. Send notification using user email
app.post('/send-to-email', async (req, res) => {
  try {
    const { email, title, body, data } = req.body;

    if (!email || !title || !body) {
      return res.status(400).json({
        success: false,
        error: 'Missing required fields: email, title, body'
      });
    }

    // Find user by email in Firestore
    const db = admin.firestore();
    const usersSnapshot = await db.collection('users')
      .where('email', '==', email)
      .get();

    if (usersSnapshot.empty) {
      return res.status(404).json({
        success: false,
        error: 'User with this email not found'
      });
    }

    const userDoc = usersSnapshot.docs[0];
    const userData = userDoc.data();
    const fcmToken = userData.fcmToken;

    if (!fcmToken) {
      return res.status(400).json({
        success: false,
        error: 'User does not have an FCM token'
      });
    }

    const result = await sendNotification(fcmToken, title, body, data);
    
    if (result.success) {
      res.json({
        success: true,
        message: 'Notification sent successfully to email',
        messageId: result.messageId,
        user: {
          uid: userDoc.id,
          email: userData.email
        }
      });
    } else {
      res.status(500).json({
        success: false,
        error: result.error
      });
    }
  } catch (error) {
    console.error('❌ Error in /send-to-email:', error);
    res.status(500).json({
      success: false,
      error: 'Internal server error'
    });
  }
});

// 3. Send to both token and email together
app.post('/send-to-both', async (req, res) => {
  try {
    const { token, email, title, body, data } = req.body;

    if ((!token && !email) || !title || !body) {
      return res.status(400).json({
        success: false,
        error: 'Missing required fields: provide either token or email, plus title and body'
      });
    }

    let fcmToken = token;
    let userInfo = {};

    // If email is provided, get token from Firestore
    if (email && !token) {
      const db = admin.firestore();
      const usersSnapshot = await db.collection('users')
        .where('email', '==', email)
        .get();

      if (usersSnapshot.empty) {
        return res.status(404).json({
          success: false,
          error: 'User with this email not found'
        });
      }

      const userDoc = usersSnapshot.docs[0];
      const userData = userDoc.data();
      fcmToken = userData.fcmToken;
      userInfo = {
        uid: userDoc.id,
        email: userData.email
      };

      if (!fcmToken) {
        return res.status(400).json({
          success: false,
          error: 'User does not have an FCM token'
        });
      }
    }

    const result = await sendNotification(fcmToken, title, body, data);
    
    if (result.success) {
      res.json({
        success: true,
        message: 'Notification sent successfully',
        messageId: result.messageId,
        sentTo: email ? 'email' : 'token',
        user: userInfo
      });
    } else {
      res.status(500).json({
        success: false,
        error: result.error
      });
    }
  } catch (error) {
    console.error('❌ Error in /send-to-both:', error);
    res.status(500).json({
      success: false,
      error: 'Internal server error'
    });
  }
});

// 4. Get user info by email
app.get('/user/:email', async (req, res) => {
  try {
    const { email } = req.params;

    const db = admin.firestore();
    const usersSnapshot = await db.collection('users')
      .where('email', '==', email)
      .get();

    if (usersSnapshot.empty) {
      return res.status(404).json({
        success: false,
        error: 'User not found'
      });
    }

    const userDoc = usersSnapshot.docs[0];
    const userData = userDoc.data();
    
    res.json({
      success: true,
      user: {
        uid: userDoc.id,
        email: userData.email,
        hasFcmToken: !!userData.fcmToken,
        fcmToken: userData.fcmToken || null,
        createdAt: userData.createdAt || null,
        lastLogin: userData.lastLoginAt || null
      }
    });

  } catch (error) {
    console.error('❌ Error in /user/:email:', error);
    res.status(500).json({
      success: false,
      error: 'Internal server error'
    });
  }
});

const PORT = process.env.PORT || 3000;
app.listen(PORT, () => {
  console.log(`🚀 Server running on port ${PORT}`);
  console.log(`📧 Available Endpoints:`);
  console.log(`   GET  / - Health check`);
  console.log(`   POST /send-to-token - Send to FCM token`);
  console.log(`   POST /send-to-email - Send to user email`);
  console.log(`   POST /send-to-both - Send to either token or email`);
  console.log(`   GET  /user/:email - Get user info`);
});