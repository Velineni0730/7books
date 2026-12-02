// Seed default users and books
require('../config/env');
const { MongoClient } = require('mongodb');
const bcrypt = require('bcryptjs');
const jwt = require('jsonwebtoken');

(async () => {
  const uri = process.env.MONGO_URI || 'mongodb://localhost:27017';
  const client = new MongoClient(uri);
  try {
    await client.connect();
    const db = client.db('7books');
    
    // Clear existing collections
    await db.collection('users').deleteMany({});
    await db.collection('books').deleteMany({});
    
    // Seed default user
    const hashedPassword = await bcrypt.hash('password123', 10);
    const user = {
      email: 'test@example.com',
      password: hashedPassword,
      name: 'Test User',
      role: 'user'
    };
    const { insertedId: userId } = await db.collection('users').insertOne(user);
    console.log('Seeded user:', user.email);
    
    // Seed default books
    const defaultBooks = [
      {
        title: 'Bushido: The Samurai Code of Japan',
        author: 'Inazo Nitobe',
        description: 'A timeless exploration of honour, discipline, courage and integrity through the philosophy of the Japanese samurai.',
        isDefault: true,
        userId: userId,
        status: 'active',
        coverImage: 'https://images.unsplash.com/photo-1506629082955-511b1aa562c8?w=400&h=600&fit=crop',
        totalPages: 120,
        createdAt: new Date()
      },
      {
        title: 'Atomic Habits',
        author: 'James Clear',
        description: 'Learn how small daily improvements compound into extraordinary long-term results through practical habit building.',
        isDefault: true,
        userId: userId,
        status: 'active',
        coverImage: 'https://images.unsplash.com/photo-1507680434567-5739c80be1ac?w=400&h=600&fit=crop',
        totalPages: 256,
        createdAt: new Date()
      },
      {
        title: 'The Alchemist',
        author: 'Paulo Coelho',
        description: 'Follow Santiago\'s unforgettable journey as he seeks his personal legend.',
        isDefault: true,
        userId: userId,
        status: 'active',
        coverImage: 'https://images.unsplash.com/photo-1544716768-5e5a8f31c747?w=400&h=600&fit=crop',
        totalPages: 208,
        createdAt: new Date()
      }
    ];
    
    const { insertedIds } = await db.collection('books').insertMany(defaultBooks);
    console.log('Seeded default books:', defaultBooks.map(b => b.title));
    
    // Generate token for test user
    const token = jwt.sign({ id: userId }, process.env.JWT_SECRET, { expiresIn: '7d' });
    console.log('Generated token for test user:', token);
    
    await client.close();
    console.log('Seeding complete');
  } catch (err) {
    console.error('Seeding error:', err);
    process.exit(1);
  }
})();