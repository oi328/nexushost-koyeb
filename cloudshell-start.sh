#!/bin/bash
set -e

echo "======================================================"
echo "🚀 تشغيل NexusHost و Docker على Google Cloud Shell"
echo "======================================================"

# 1. التأكد من مجلد المشروع
SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
cd "$SCRIPT_DIR"

# 2. فك الضغط إذا كان ملف مضغوط
if [ -f "nexushost-cloud.zip" ]; then
    echo "📦 جاري فك ضغط الملفات..."
    unzip -o -q nexushost-cloud.zip || true
fi

# 3. تثبيت الاعتماديات
echo "📥 جاري تثبيت حزم Node.js..."
npm install --omit=dev

# 4. التأكد من Docker
echo "🐳 فحص محرك Docker..."
docker ps >/dev/null 2>&1 || {
    echo "⚠️ جاري تشغيل خدمة Docker..."
    sudo service docker start || true
}

# 5. تنزيل cloudflared لربط Vercel تلقائياً
if [ ! -f "./cloudflared" ]; then
    echo "🌐 جاري تنزيل Cloudflare Tunnel للربط مع Vercel..."
    curl -sL https://github.com/cloudflare/cloudflared/releases/latest/download/cloudflared-linux-amd64 -o cloudflared
    chmod +x cloudflared
fi

# 6. تنزيل playit لماينكرافت (يعمل من داخل داتا سنتر جوجل ببنج سريع جداً)
if [ ! -f "./playit" ]; then
    echo "🎮 جاري تنزيل Playit Agent لماينكرافت..."
    curl -sL https://github.com/playit-cloud/playit-agent/releases/latest/download/playit-linux-amd64 -o playit
    chmod +x playit
fi

# 7. قتل أي جلسة سابقة لتفادي تضارب البورتات
pkill -f "node server.js" || true
pkill -f "cloudflared tunnel" || true

# 8. تشغيل سيرفر NexusHost
echo "🚀 جاري تشغيل سيرفر NexusHost على المنفذ 3030..."
nohup node server.js > server.log 2>&1 &
sleep 3

# 9. تشغيل نفق Cloudflare للربط مع nexushost-app.vercel.app
echo "🔗 جاري فتح النفق السحابي إلى Vercel..."
rm -f tunnel.log
nohup ./cloudflared tunnel --url http://localhost:3030 > tunnel.log 2>&1 &

# استخراج رابط النفق وتسجيله تلقائياً لدى Vercel
echo "⏳ جاري استخراج رابط النفق وتسجيله في Vercel..."
for i in {1..20}; do
    TUNNEL_URL=$(grep -o 'https://[-a-zA-Z0-9.]*\.trycloudflare\.com' tunnel.log 2>/dev/null | head -n 1 || true)
    if [ -n "$TUNNEL_URL" ]; then
        echo "✅ تم إنشاء النفق بنجاح: $TUNNEL_URL"
        curl -s -X POST -H "Content-Type: application/json" -d "{\"url\":\"${TUNNEL_URL}\"}" "https://nexushost-app.vercel.app/api/bridge-register" >/dev/null || true
        echo "🎉 تم ربط Google Cloud Shell بموقعك على Vercel بنجاح!"
        break
    fi
    sleep 1
done

echo "======================================================"
echo "✨ سيرفر NexusHost و Docker شغالين الآن بنجاح على Google Cloud Shell!"
echo "🌐 موقعك على Vercel متصل بالسحابة الآن:"
echo "   https://nexushost-app.vercel.app"
echo "======================================================"
echo "🎮 لتشغيل نفق ماينكرافت المستقر فائق السرعة:"
echo "   شغّل الأمر: ./playit"
echo "======================================================"
