// بيانات الوثائق الأولية
const documentsData = [
    {
        id: 1,
        title: "الهوية الوطنية",
        status: "expiring",
        expiryDate: "15-01-2027",
        category: "هوية",
        daysLeft: 15
    },
    {
        id: 2,
        title: "جواز السفر",
        status: "valid",
        expiryDate: "12-08-2029",
        category: "جوازات",
        daysLeft: 955
    },
    {
        id: 3,
        title: "رخصة القيادة",
        status: "expiring",
        expiryDate: "20-02-2027",
        category: "مركبات",
        daysLeft: 20
    },
    {
        id: 4,
        title: "الفحص الدوري للمركبة",
        status: "valid",
        expiryDate: "05-11-2027",
        category: "مركبات",
        daysLeft: 310
    },
    {
        id: 5,
        title: "تصريح الإقامة",
        status: "valid",
        expiryDate: "30-06-2028",
        category: "إقامة",
        daysLeft: 550
    }
];

// دالة عرض البطاقات في لوحة التحكم
function renderDocuments(filter = 'all') {
    const grid = document.getElementById('documents-grid');
    grid.innerHTML = '';

    const filtered = documentsData.filter(doc => {
        if (filter === 'expiring') return doc.status === 'expiring';
        if (filter === 'valid') return doc.status === 'valid';
        return true;
    });

    filtered.forEach(doc => {
        const badgeColor = doc.status === 'expiring' 
            ? 'bg-amber-100 text-amber-800 border-amber-300' 
            : 'bg-teal-100 text-teal-800 border-teal-300';
            
        const card = `
            <div class="bg-white rounded-2xl p-6 shadow-card border border-gray-100 flex flex-col justify-between space-y-4">
                <div class="flex justify-between items-start">
                    <div>
                        <span class="text-xs font-semibold uppercase tracking-wider text-gray-400">${doc.category}</span>
                        <h3 class="text-lg font-bold text-gray-900 mt-1">${doc.title}</h3>
                    </div>
                    <span class="px-3 py-1 rounded-full text-xs font-medium border ${badgeColor}">
                        ${doc.status === 'expiring' ? 'تقترب من الانتهاء' : 'سارية'}
                    </span>
                </div>
                
                <div class="border-t pt-4 flex justify-between items-center text-sm text-gray-600">
                    <div>
                        <p class="text-xs text-gray-400">تاريخ الانتهاء</p>
                        <p class="font-medium">${doc.expiryDate}</p>
                    </div>
                    ${doc.status === 'expiring' ? `
                        <button onclick="openRenewalModal('${doc.title}')" class="bg-primary text-white px-4 py-2 rounded-xl text-xs font-semibold hover:bg-blue-900 transition">
                            تجديد
                        </button>
                    ` : ''}
                </div>
            </div>
        `;
        grid.innerHTML += card;
    });
}

// دالة تصفية الوثائق
function filterDocuments(filter) {
    // تحديث أزرار التصفية
    document.querySelectorAll('.filter-btn').forEach(btn => {
        btn.classList.remove('bg-gray-100', 'text-gray-800');
        btn.classList.add('text-gray-600');
    });
    event.target.classList.add('bg-gray-100', 'text-gray-800');
    
    renderDocuments(filter);
}

// النافذة المنبثقة للتجديد
let activeRenewalTarget = '';

function openRenewalModal(docTitle) {
    activeRenewalTarget = docTitle;
    document.getElementById('modal-title').innerText = `تجديد: ${docTitle}`;
    document.getElementById('modal-desc').innerText = `سيتم البدء بإجراءات التجديد لـ ${docTitle} وربطها بحسابك الرقمي.`;
    document.getElementById('renewal-modal').classList.remove('hidden');
    document.getElementById('renewal-modal').classList.add('flex');
}

function closeRenewalModal() {
    document.getElementById('renewal-modal').classList.add('hidden');
    document.getElementById('renewal-modal').classList.remove('flex');
}

// تأكيد التجديد وتحريك شريط التقدم
function confirmRenewal() {
    closeRenewalModal();
    
    // إشعار تأكيد
    showToast(`تم بدء طلب تجديد ${activeRenewalTarget} بنجاح.`);

    // محاكاة تحريك شريط التقدم
    const progressBar = document.getElementById('progress-bar');
    const trackerStatus = document.getElementById('tracker-status');
    
    progressBar.style.width = '75%`;
    trackerStatus.innerText = 'المرحلة الحالية: حجز الموعد';

    setTimeout(() => {
        progressBar.style.width = '100%';
        trackerStatus.innerText = 'المرحلة الحالية: إصدار الوثيقة';
    }, 2000);
}

// عرض الإشعارات (Toast)
function showToast(message) {
    const toast = document.getElementById('toast');
    toast.innerText = message;
    toast.classList.remove('hidden');
    toast.classList.add('show');

    setTimeout(() => {
        toast.classList.remove('show');
        setTimeout(() => toast.classList.add('hidden'), 300);
    }, 4000);
}

// حجز المواعيد
function bookAppointment() {
    const type = document.getElementById('appointment-type').value;
    const date = document.getElementById('appointment-date').value;

    if (!date) {
        alert('الرجاء اختيار التاريخ أولاً.');
        return;
    }

    const appointmentsList = document.getElementById('appointments-list');
    
    // إذا كانت هذه أول إضافة، احذف نص "لا توجد مواعيد"
    if (appointmentsList.querySelector('p')) {
        appointmentsList.innerHTML = '';
    }

    const appItem = `
        <div class="bg-gray-50 border border-gray-200 rounded-xl p-4 flex justify-between items-center">
            <div>
                <p class="font-bold text-gray-900">${type}</p>
                <p class="text-xs text-gray-500 mt-1">الموعد: ${date}</p>
            </div>
            <span class="bg-green-100 text-green-800 px-3 py-1 rounded-full text-xs font-semibold">
                مؤكد
            </span>
        </div>
    `;

    appointmentsList.innerHTML += appItem;
    showToast('تم حجز الموعد بنجاح.');
}

// تشغيل الوظائف عند تحميل الصفحة
document.addEventListener('DOMContentLoaded', () => {
    renderDocuments();
});
