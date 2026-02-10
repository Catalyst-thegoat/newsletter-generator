const express = require('express');
const crypto = require('crypto');
const fs = require('fs');
const path = require('path');
const stripe = require('stripe')(process.env.STRIPE_SECRET_KEY || 'sk_test_placeholder');

const app = express();
const PORT = process.env.PORT || 3007;
const DB_FILE = path.join(__dirname, 'data.json');

function loadDB() {
    try { return JSON.parse(fs.readFileSync(DB_FILE, 'utf8')); }
    catch { return { newsletters: [], subscribers: [], stats: { sent: 0, opens: 0, clicks: 0 } }; }
}
function saveDB(db) { fs.writeFileSync(DB_FILE, JSON.stringify(db, null, 2)); }

app.use(express.json());
app.use(express.static('public'));

// Generate newsletter content
function generateNewsletter(data) {
    const { topic, tone, length } = data;
    
    const tones = {
        professional: { opener: "Dear Valued Reader,", closer: "Best regards," },
        casual: { opener: "Hi there!", closer: "Cheers," },
        friendly: { opener: "Hey friend!", closer: "Talk soon," },
        witty: { opener: "What's up, reader?", closer: "Until next time," }
    };
    
    const t = tones[tone] || tones.professional;
    
    const content = `
Hi ${t.opener}

${topic ? `Today we're diving into: ${topic}` : "Here are this week's top insights:"}

Here's what we'll cover:
• Key insight #1
• Practical tip you can apply today  
• Action item for the week ahead

${t.closer}
The Team
`;
    
    const subjectLines = [
        `${topic || "This Week's"} Insights Inside`,
        `Don't miss: ${topic || "our latest update"}`,
        `Quick read: ${topic || "everything you need to know"}`,
        `${topic || "Weekly"} news you can use`
    ];
    
    return {
        subject: subjectLines[Math.floor(Math.random() * subjectLines.length)],
        body: content.trim(),
        tips: [
            "Send between Tuesday-Thursday for best open rates",
            "Keep subject lines under 50 characters",
            "Include one clear call-to-action"
        ]
    };
}

// API: Generate newsletter
app.post('/api/generate', (req, res) => {
    const { topic, tone, length } = req.body;
    
    const db = loadDB();
    const today = new Date().toDateString();
    const todayGenerated = db.generations?.filter(g => g.date === today)?.length || 0;
    
    if (todayGenerated >= 3) {
        return res.status(429).json({ error: 'Daily limit reached. Upgrade to Pro.', upgradeUrl: '/pro' });
    }
    
    const result = generateNewsletter({ topic, tone, length });
    
    db.generations = db.generations || [];
    db.generations.push({ date: today, topic, tone, timestamp: new Date().toISOString() });
    saveDB(db);
    
    res.json({ ...result, remaining: 3 - todayGenerated - 1 });
});

// API: Create newsletter
app.post('/api/newsletters', (req, res) => {
    const { subject, body, scheduledDate } = req.body;
    if (!subject || !body) return res.status(400).json({ error: 'subject and body required' });
    
    const db = loadDB();
    const newsletter = {
        id: crypto.randomBytes(4).toString('hex'),
        subject,
        body,
        status: scheduledDate ? 'scheduled' : 'draft',
        scheduledDate,
        sent: 0,
        opens: 0,
        clicks: 0,
        created: new Date().toISOString()
    };
    
    db.newsletters = db.newsletters || [];
    db.newsletters.push(newsletter);
    saveDB(db);
    
    res.json({ success: true, newsletter });
});

// API: Get newsletters
app.get('/api/newsletters', (req, res) => {
    const db = loadDB();
    res.json({ newsletters: db.newsletters || [] });
});

// API: Add subscriber
app.post('/api/subscribers', (req, res) => {
    const { email, name } = req.body;
    if (!email) return res.status(400).json({ error: 'email required' });
    
    const db = loadDB();
    if (db.subscribers?.find(s => s.email === email)) {
        return res.status(400).json({ error: 'Already subscribed' });
    }
    
    if (db.subscribers?.length >= 500 && !req.headers['x-pro']) {
        return res.status(429).json({ error: 'Free limit reached. Upgrade to Pro.', upgradeUrl: '/pro' });
    }
    
    const subscriber = {
        id: crypto.randomBytes(4).toString('hex'),
        email,
        name: name || '',
        status: 'active',
        subscribed: new Date().toISOString()
    };
    
    db.subscribers = db.subscribers || [];
    db.subscribers.push(subscriber);
    saveDB(db);
    
    res.json({ success: true, subscriber });
});

// API: Get stats
app.get('/api/stats', (req, res) => {
    const db = loadDB();
    const newsletters = db.newsletters || [];
    const subscribers = db.subscribers || [];
    
    res.json({
        totalSent: newsletters.filter(n => n.status === 'sent').reduce((sum, n) => sum + (n.sent || 0), 0),
        openRate: newsletters.length ? Math.round(newsletters.reduce((sum, n) => sum + (n.opens || 0), 0) / Math.max(1, newsletters.filter(n => n.status === 'sent').length)) : 0,
        clickRate: newsletters.length ? Math.round(newsletters.reduce((sum, n) => sum + (n.clicks || 0), 0) / Math.max(1, newsletters.filter(n => n.status === 'sent').length)) : 0,
        subscribers: subscribers.length,
        newsletters: newsletters.length
    });
});

// API: Stripe checkout
app.post('/api/create-checkout', async (req, res) => {
    try {
        const session = await stripe.checkout.sessions.create({
            payment_method_types: ['card'],
            line_items: [{
                price_data: {
                    currency: 'usd',
                    product_data: { name: 'Newsletter Generator Pro' },
                    unit_amount: 1999,
                },
                quantity: 1,
            }],
            mode: 'payment',
            success_url: '/dashboard?success=true',
            cancel_url: '/dashboard?canceled=true',
        });
        res.json({ url: session.url });
    } catch (e) {
        res.status(500).json({ error: e.message });
    }
});

app.listen(PORT, () => {
    console.log(`📰 Newsletter Generator v5 on port ${PORT}`);
});
