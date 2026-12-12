import { Locale } from '../types/stocktaking';

export interface StocktakingStrings {
  appName: string;
  appSubtitle: string;
  langToggle: string;
  langToggleAria: string;
  themeToDark: string;
  themeToLight: string;
  roles: {
    owner: string;
    counter: string;
  };
  tabs: {
    quickCount: string;
    comparison: string;
    ownerDashboard: string;
  };
  header: {
    activeSession: string;
    noActiveSession: string;
    archivedBadge: string;
    switchUser: string;
    signOut: string;
    online: string;
    offline: string;
    synced: string;
    syncing: string;
    pendingSync: (count: number) => string;
  };
  login: {
    title: string;
    subtitle: string;
    teamTab: string;
    ownerTab: string;
    pinModeLabel: string;
    secretCodePlaceholder: string;
    usernameLabel: string;
    usernamePlaceholder: string;
    pinLabel: string;
    pinPlaceholder: string;
    teamSignInBtn: string;
    googleSignInBtn: string;
    emailDivider: string;
    emailLabel: string;
    emailPlaceholder: string;
    passwordLabel: string;
    passwordPlaceholder: string;
    showPasswordAria: string;
    hidePasswordAria: string;
    forgotPasswordBtn: string;
    resetPasswordTitle: string;
    resetPasswordHint: string;
    sendResetBtn: string;
    resetSentMsg: (email: string) => string;
    resetErrorMsg: string;
    emailSignInBtn: string;
    ownerHint: string;
    invalidPinError: string;
    inactiveAccountError: string;
    notAuthorizedEmailError: string;
    invalidEmailCredsError: string;
    popupClosedError: string;
    signingIn: string;
    assignedSessionBadgeLabel: string;
    assignedSessionsBadgeLabel: string;
  };
  camera: {
    openButton: string;
    modalTitle: string;
    guideHint: string;
    close: string;
    switchCamera: string;
    torchOn: string;
    torchOff: string;
    starting: string;
    permissionError: string;
    notSupportedError: string;
  };
  quickCount: {
    noSessionTitle: string;
    noSessionBody: string;
    noAssignedSessionTitle: string;
    noAssignedSessionBody: string;
    switchStoreLabel: string;
    archivedBanner: string;
    preStockBannerTitle: (count: number, fileName: string) => string;
    preStockBannerEmpty: string;
    uploadPreStockBtn: string;
    barcodeLabel: string;
    barcodePlaceholder: string;
    lookupBtn: string;
    itemFoundBadge: string;
    preStockMatchBadge: string;
    multiLocationTitle: (count: number) => string;
    multiLocationPrompt: string;
    systemQtyLabel: string;
    shelfBadgePrefix: string;
    shelfLabel: string;
    shelfPlaceholder: string;
    categoryLabel: string;
    expiryLabel: string;
    expiryRequiredNote: string;
    unknownItemTitle: string;
    unknownItemHint: string;
    itemNameLabel: string;
    itemNamePlaceholder: string;
    qtyLabel: string;
    saveBtn: string;
    cancelBtn: string;
    savedToast: (name: string, qty: number) => string;
    searchPlaceholder: string;
    allCategories: string;
    myItemsOnly: string;
    allItems: string;
    sessionFilterLabel: string;
    allSessionsFilter: string;
    storeBadgePrefix: string;
    exportExcelBtn: string;
    exportAllBtn: string;
    emptyItems: string;
    countedByLabel: string;
    readOnlyOtherUser: string;
    unnamedItem: string;
    noShelf: string;
    deleteAria: string;
  };
  duplicateModal: {
    title: string;
    subtitle: string;
    countedBy: string;
    currentQty: string;
    shelfLabel: string;
    addQtyLabel: string;
    addAndSaveBtn: string;
    cancelBtn: string;
  };
  comparison: {
    title: string;
    subtitle: string;
    storeScopeLabel: string;
    allStoresOption: string;
    refreshAllStoresBtn: string;
    uploadSystemBtn: string;
    replaceSystemBtn: string;
    downloadSampleBtn: string;
    clearSystemBtn: string;
    exportComparisonBtn: string;
    exportAllComparisonBtn: string;
    loadedSystemInfo: (count: number, fileName: string) => string;
    noSystemInfo: string;
    summary: {
      total: string;
      matched: string;
      shortage: string;
      surplus: string;
      unlisted: string;
    };
    filters: {
      all: string;
      variances: string;
      shortage: string;
      surplus: string;
      matched: string;
      unlisted: string;
    };
    shelfFilterAll: string;
    userFilterAll: string;
    searchPlaceholder: string;
    columns: {
      barcode: string;
      name: string;
      shelf: string;
      category: string;
      systemQty: string;
      countedQty: string;
      difference: string;
      status: string;
      users: string;
    };
    statusLabels: {
      matched: string;
      shortage: string;
      surplus: string;
      unlisted: string;
    };
    emptyTitle: string;
    emptyBody: string;
  };
  owner: {
    sessionsTab: string;
    teamTab: string;
    catalogTab: string;
    categoriesTab: string;
    createSessionTitle: string;
    clientNameLabel: string;
    clientNamePlaceholder: string;
    requireExpiryLabel: string;
    unknownModeLabel: string;
    unknownModeSkip: string;
    unknownModePrompt: string;
    defaultCategoryLabel: string;
    assignedUsersLabel: string;
    assignedUsersHint: string;
    sessionUsersCreateTitle: string;
    sessionUsersCreateHint: string;
    addSessionUserRowBtn: string;
    sessionUserNamePlaceholder: string;
    sessionUserPinPlaceholder: string;
    existingGlobalUsersLabel: string;
    sessionScopedUserBadge: string;
    globalUserBadge: string;
    addAndLinkUserBtn: string;
    duplicateUserError: string;
    incompleteUserRowError: string;
    noTeamCountersHint: string;
    unassignedBadge: string;
    assignedToPrefix: string;
    editSessionBtn: string;
    saveSessionChangesBtn: string;
    createSessionBtn: string;
    preStockSectionTitle: string;
    preStockSectionDesc: string;
    uploadPreStockExcelBtn: string;
    downloadSampleExcelBtn: string;
    clearPreStockBtn: string;
    preStockLoadedStatus: (count: number, fileName: string) => string;
    preStockNoneStatus: string;
    activeSessionsTitle: string;
    archivedSessionsTitle: string;
    selectActiveBtn: string;
    activeNowBadge: string;
    finishArchiveBtn: string;
    reopenBtn: string;
    deleteSessionBtn: string;
    exportSessionExcelBtn: string;
    teamPinTitle: string;
    teamPinSubtitle: string;
    memberNameLabel: string;
    memberNamePlaceholder: string;
    memberPinLabel: string;
    memberPinPlaceholder: string;
    memberRoleLabel: string;
    addMemberBtn: string;
    invitesTitle: string;
    invitesSubtitle: string;
    inviteEmailLabel: string;
    inviteEmailPlaceholder: string;
    inviteNameLabel: string;
    inviteNamePlaceholder: string;
    invitePasswordLabel: string;
    invitePasswordPlaceholder: string;
    addInviteBtn: string;
    sendPasswordResetBtn: string;
    catalogTitle: string;
    catalogSubtitle: string;
    importCatalogBtn: string;
    exportCatalogBtn: string;
    bulkShelfPlaceholder: string;
    applyBulkShelfBtn: string;
    selectAllLabel: string;
    deleteSelectedBtn: string;
    confirmDeleteSelectedBtn: (count: number) => string;
    deletedSelectedToast: (count: number) => string;
    selectedCount: (count: number) => string;
    addCatalogItemTitle: string;
    catalogSearchPlaceholder: string;
    categoriesTitle: string;
    catNameArLabel: string;
    catNameEnLabel: string;
    addCategoryBtn: string;
    confirmDeleteAction: string;
    cancelAction: string;
  };
}

export const STOCKTAKING_STRINGS: Record<Locale, StocktakingStrings> = {
  ar: {
    appName: 'إيليت ستوك',
    appSubtitle: 'منصة الجرد السريع وإدارة المستودعات',
    langToggle: 'EN',
    langToggleAria: 'Switch to English',
    themeToDark: 'الوضع الداكن',
    themeToLight: 'الوضع الفاتح',
    roles: {
      owner: 'المالك',
      counter: 'جارد',
    },
    tabs: {
      quickCount: 'الجرد السريع',
      comparison: 'مقارنة الجرد',
      ownerDashboard: 'لوحة المالك',
    },
    header: {
      activeSession: 'الجلسة النشطة',
      noActiveSession: 'لا توجد جلسة محددة',
      archivedBadge: 'مؤرشفة (7 أيام)',
      switchUser: 'تبديل المستخدم',
      signOut: 'تسجيل الخروج',
      online: 'متصل',
      offline: 'غير متصل',
      synced: 'متزامن مع السحابة',
      syncing: 'جارٍ المزامنة...',
      pendingSync: (count) => `بانتظار الرفع (${count})`,
    },
    login: {
      title: 'تسجيل الدخول إلى إيليت ستوك',
      subtitle: 'نظام الجرد الفوري بالباركود والمواقع ومقارنة كميات النظام',
      teamTab: 'دخول فريق الجرد (PIN / كود)',
      ownerTab: 'دخول الإدارة والمالك',
      pinModeLabel: 'أدخل الاسم ورمز PIN أو الكود السري',
      secretCodePlaceholder: 'الكود السري (مثال: 1234)',
      usernameLabel: 'اسم المستخدم (اختياري مع الكود المميز)',
      usernamePlaceholder: 'مثال: أحمد',
      pinLabel: 'رمز PIN / الكود السري',
      pinPlaceholder: 'أدخل رمز PIN...',
      teamSignInBtn: 'دخول للجرد',
      googleSignInBtn: 'المتابعة بحساب Google',
      emailDivider: 'أو الدخول بالبريد الإلكتروني وكلمة المرور',
      emailLabel: 'البريد الإلكتروني',
      emailPlaceholder: 'name@company.com',
      passwordLabel: 'كلمة المرور',
      passwordPlaceholder: '••••••••',
      showPasswordAria: 'إظهار كلمة المرور',
      hidePasswordAria: 'إخفاء كلمة المرور',
      forgotPasswordBtn: 'نسيت كلمة المرور؟ / إعادة تعيين',
      resetPasswordTitle: 'إعادة تعيين كلمة المرور',
      resetPasswordHint:
        'أدخل بريدك الإلكتروني وسنرسل لك رابطاً فورياً لإعادة تعيين كلمة المرور.',
      sendResetBtn: 'إرسال رابط إعادة التعيين',
      resetSentMsg: (email) => `تم إرسال رابط إعادة تعيين كلمة المرور إلى ${email}.`,
      resetErrorMsg: 'تعذر إرسال رابط التعيين. تأكد من صحة البريد الإلكتروني.',
      emailSignInBtn: 'تسجيل الدخول بالبريد',
      ownerHint: 'حساب المالك الأساسي أو الحسابات المصرح لها من لوحة المالك.',
      invalidPinError: 'رمز PIN أو اسم المستخدم غير صحيح.',
      inactiveAccountError: 'تم تعطيل هذا الحساب من قبل المالك.',
      notAuthorizedEmailError:
        'هذا البريد غير مضاف في قائمة المصرح لهم. اطلب من المالك إضافتك من لوحة المالك.',
      invalidEmailCredsError: 'البريد الإلكتروني أو كلمة المرور غير صحيحة.',
      popupClosedError: 'تم إغلاق نافذة Google قبل إتمام الدخول.',
      signingIn: 'جارٍ تسجيل الدخول...',
      assignedSessionBadgeLabel: 'الجلسة / المحل المخصص لك',
      assignedSessionsBadgeLabel: 'الجلسات / المحلات المخصصة لك',
    },
    camera: {
      openButton: 'فتح الكاميرا لمسح الباركود',
      modalTitle: 'ماسح الباركود بالكاميرا الخلفية',
      guideHint: 'وجّه الباركود على الخط الأحمر في المنتصف للمسح التلقائي',
      close: 'إغلاق',
      switchCamera: 'تبديل الكاميرا',
      torchOn: 'تشغيل الفلاش',
      torchOff: 'إيقاف الفلاش',
      starting: 'جارٍ تشغيل الكاميرا الخلفية...',
      permissionError: 'تعذر الوصول إلى الكاميرا. اسمح بالصلاحية أو استخدم الإدخال اليدوي.',
      notSupportedError: 'الكاميرا غير متوفرة. استخدم الإدخال اليدوي أو قارئ الليزر.',
    },
    quickCount: {
      noSessionTitle: 'لا توجد جلسة جرد نشطة حالياً',
      noSessionBody:
        'قم بإنشاء جلسة جديدة أو تفعيل جلسة من "لوحة المالك" للبدء بمسح الباركود.',
      noAssignedSessionTitle: 'لا توجد جلسات أو محلات مخصصة لك حالياً',
      noAssignedSessionBody:
        'اطلب من المالك تعيين اسمك في الجلسة المطلوبة من لوحة المالك لتظهر لك هنا.',
      switchStoreLabel: 'المحل / الجلسة المخصصة لك',
      archivedBanner: 'هذه الجلسة مؤرشفة (للقراءة والتصدير فقط).',
      preStockBannerTitle: (count, fileName) =>
        `ملف الأصناف السابقة محمّل (${count.toLocaleString('en-US')} صنف/موقع${
          fileName ? ` — ${fileName}` : ''
        })`,
      preStockBannerEmpty:
        'لم يتم رفع ملف الأصناف السابقة والمواقع لهذه الجلسة بعد (يمكن رفعه من هنا أو لوحة المالك).',
      uploadPreStockBtn: 'رفع ملف الأصناف السابقة (Excel)',
      barcodeLabel: 'الباركود (قارئ الليزر أو الإدخال اليدوي)',
      barcodePlaceholder: 'امسح الباركود أو اكتبه ثم اضغط Enter...',
      lookupBtn: 'بحث',
      itemFoundBadge: 'صنف مسجّل في الكتالوج',
      preStockMatchBadge: 'مدرج في ملف الأصناف السابقة',
      multiLocationTitle: (count) => `هذا الصنف موجود في ${count} مواقع مختلفة`,
      multiLocationPrompt: 'اختر الموقع الذي تجرده الآن ثم أدخل العدد:',
      systemQtyLabel: 'الكمية السابقة بالملف',
      shelfBadgePrefix: 'الموقع / الرف',
      shelfLabel: 'الموقع / الرف',
      shelfPlaceholder: 'مثال: الرف 1 أو A-2 أو رف الألبان',
      categoryLabel: 'التصنيف',
      expiryLabel: 'تاريخ الانتهاء',
      expiryRequiredNote: 'مطلوب لهذه الجلسة',
      unknownItemTitle: 'صنف غير مسجّل في الملف أو الكتالوج',
      unknownItemHint: 'يمكنك إدخال اسمه والموقع والكمية ليتم حفظه.',
      itemNameLabel: 'اسم الصنف',
      itemNamePlaceholder: 'اكتب اسم الصنف...',
      qtyLabel: 'الكمية المجرودة',
      saveBtn: 'حفظ العدد',
      cancelBtn: 'إلغاء',
      savedToast: (name, qty) => `تم حفظ (${qty}) للصنف: ${name}`,
      searchPlaceholder: 'ابحث بالباركود أو الاسم أو الرف / الموقع...',
      allCategories: 'الكل',
      myItemsOnly: 'جردي فقط',
      allItems: 'جميع المستخدمين',
      sessionFilterLabel: 'تصفية حسب الجلسة / المحل',
      allSessionsFilter: 'كل الجلسات',
      storeBadgePrefix: 'المحل',
      exportExcelBtn: 'تصدير جردي (Excel)',
      exportAllBtn: 'تصدير الكل (Excel)',
      emptyItems: 'لم يتم جرد أي أصناف في هذه الجلسة بعد.',
      countedByLabel: 'بواسطة',
      readOnlyOtherUser: 'مسجّل بواسطة مستخدم آخر (للقراءة فقط)',
      unnamedItem: 'صنف غير مسمى',
      noShelf: 'غير محدد',
      deleteAria: 'حذف الصنف',
    },
    duplicateModal: {
      title: 'تنبيه: صنف مجرود مسبقاً',
      subtitle: 'هذا الصنف مسجّل مسبقاً في نفس الجلسة والموقع. هل تريد إضافة العدد الجديد إليه؟',
      countedBy: 'سُجّل بواسطة',
      currentQty: 'الكمية المسجلة حالياً',
      shelfLabel: 'الموقع / الرف',
      addQtyLabel: 'الكمية الإضافية',
      addAndSaveBtn: 'إضافة وحفظ الإجمالي',
      cancelBtn: 'إلغاء',
    },
    comparison: {
      title: 'مقارنة الجرد (الكمية السابقة مقابل الجرد الفعلي)',
      subtitle:
        'قارن الأصناف المجرودة مع ملفات النظام لكل محل، أو صدّر المقارنة النهائية الشاملة لكل الجلسات والمحلات.',
      storeScopeLabel: 'نطاق الجلسة / المحل',
      allStoresOption: 'جميع الجلسات والمحلات (المقارنة النهائية الشاملة)',
      refreshAllStoresBtn: 'تحديث كل المحلات',
      uploadSystemBtn: 'استيراد ملف الأصناف السابقة (Excel)',
      replaceSystemBtn: 'تحديث ملف النظام (Excel)',
      downloadSampleBtn: 'تنزيل نموذج (.xlsx)',
      clearSystemBtn: 'مسح ملف النظام',
      exportComparisonBtn: 'تحميل المقارنة (Excel .xlsx)',
      exportAllComparisonBtn: 'تحميل المقارنة النهائية الشاملة (كل المحلات)',
      loadedSystemInfo: (count, fileName) =>
        `تم ربط ${count.toLocaleString('en-US')} سجل من ملف (${fileName || 'النظام'})`,
      noSystemInfo: 'ارفع ملف Excel بالأصناف السابقة والمواقع للبدء بالمقارنة الدقيقة.',
      summary: {
        total: 'الإجمالي',
        matched: 'مطابق',
        shortage: 'نقص',
        surplus: 'زيادة',
        unlisted: 'غير مسجل بالنظام',
      },
      filters: {
        all: 'الكل',
        variances: 'الفروقات فقط',
        shortage: 'النقص',
        surplus: 'الزيادة',
        matched: 'المطابق',
        unlisted: 'غير مسجل',
      },
      shelfFilterAll: 'كل الرفوف / المواقع',
      userFilterAll: 'كل المستخدمين',
      searchPlaceholder: 'ابحث بالباركود أو الاسم أو الرف أو المستخدم...',
      columns: {
        barcode: 'الباركود',
        name: 'اسم الصنف',
        shelf: 'الموقع / الرف',
        category: 'التصنيف',
        systemQty: 'كمية النظام',
        countedQty: 'الكمية المجردة',
        difference: 'الفرق',
        status: 'الحالة',
        users: 'المستخدم',
      },
      statusLabels: {
        matched: 'مطابق',
        shortage: 'نقص',
        surplus: 'زيادة',
        unlisted: 'غير مسجل في النظام',
      },
      emptyTitle: 'لا توجد بيانات مقارنة بعد',
      emptyBody: 'ارفع ملف الأصناف السابقة (Excel) أو قم بجرد أصناف في الجلسة لعرض المقارنة.',
    },
    owner: {
      sessionsTab: 'الجلسات وملف قبل الجرد',
      teamTab: 'الفريق والصلاحيات',
      catalogTab: 'الكتالوج والرفوف',
      categoriesTab: 'التصنيفات',
      createSessionTitle: 'إنشاء جلسة جرد جديدة',
      clientNameLabel: 'اسم المحل / العميل',
      clientNamePlaceholder: 'مثال: صيدلية النخبة - فرع 1',
      requireExpiryLabel: 'تفعيل إلزام تاريخ الانتهاء',
      unknownModeLabel: 'عند مسح صنف غير مسجل بالملف أو الكتالوج:',
      unknownModeSkip: 'إدخال الكمية والرف مباشرة دون إلزام الاسم',
      unknownModePrompt: 'طلب إدخال اسم الصنف قبل الحفظ',
      defaultCategoryLabel: 'التصنيف الافتراضي',
      assignedUsersLabel: 'المستخدمون المسموح لهم بهذه الجلسة',
      assignedUsersHint:
        'اختر المستخدمين الجاردين المسموح لهم برؤية هذا المحل والعمل على هذه الجلسة.',
      sessionUsersCreateTitle: 'إنشاء مستخدمي هذه الجلسة (مرتبطين بها مباشرة)',
      sessionUsersCreateHint:
        'أضف اسم كل جارد ورمز PIN الخاص به ليتم إنشاؤه وربطه بهذه الجلسة فقط تلقائياً.',
      addSessionUserRowBtn: '+ إضافة مستخدم آخر للجلسة',
      sessionUserNamePlaceholder: 'اسم المستخدم (مثال: يوزر 1)',
      sessionUserPinPlaceholder: 'رمز PIN / الكود (مثال: 1111)',
      existingGlobalUsersLabel: 'أو ربط مستخدمين عامّين موجودين:',
      sessionScopedUserBadge: 'تابع للجلسة',
      globalUserBadge: 'مستخدم عام',
      addAndLinkUserBtn: 'إنشاء وربط بالجلسة',
      duplicateUserError: 'يوجد مستخدم بنفس الاسم ورمز PIN بالفعل.',
      incompleteUserRowError: 'يرجى إدخال الاسم ورمز PIN معاً لكل مستخدم مُضاف.',
      noTeamCountersHint: 'أنشئ مستخدمي الجلسة أعلاه أو أضف مستخدمين عامّين من «الفريق والصلاحيات».',
      unassignedBadge: 'لم يُعيَّن مستخدمون بعد',
      assignedToPrefix: 'المعيّنون',
      editSessionBtn: 'تعديل المستخدمين / الجلسة',
      saveSessionChangesBtn: 'حفظ التعديلات',
      createSessionBtn: 'إنشاء الجلسة والمستخدمين وتفعيلها',
      preStockSectionTitle: 'ملف الأصناف السابقة والمواقع للجلسة النشطة (قبل الجرد)',
      preStockSectionDesc:
        'ارفع ملف Excel بالترتيب الموحد (الباركود، اسم الصنف، الموقع / الرف، كمية النظام...). سيصل فوراً لجميع الجاردين ليظهر لهم مكان كل صنف عند مسح الباركود.',
      uploadPreStockExcelBtn: 'رفع / تحديث ملف الأصناف السابقة (Excel)',
      downloadSampleExcelBtn: 'تنزيل نموذج موحد (.xlsx)',
      clearPreStockBtn: 'حذف ملف النظام من الجلسة',
      preStockLoadedStatus: (count, fileName) =>
        `محمّل للجلسة النشطة: ${count.toLocaleString('en-US')} صنف/موقع (${fileName || 'Excel'})`,
      preStockNoneStatus: 'لا يوجد ملف أصناف سابقة مرفوع لهذه الجلسة بعد.',
      activeSessionsTitle: 'الجلسات النشطة',
      archivedSessionsTitle: 'الجلسات المؤرشفة (تحفظ 7 أيام)',
      selectActiveBtn: 'تفعيل للعمل',
      activeNowBadge: 'نشطة الآن',
      finishArchiveBtn: 'إنهاء وأرشفة',
      reopenBtn: 'إعادة فتح',
      deleteSessionBtn: 'حذف',
      exportSessionExcelBtn: 'تصدير (Excel)',
      teamPinTitle: 'حسابات الفريق السريعة (اسم + PIN)',
      teamPinSubtitle: 'تُزامَن تلقائياً عبر الأجهزة للدخول السريع دون بريد إلكتروني.',
      memberNameLabel: 'الاسم',
      memberNamePlaceholder: 'مثال: محمد',
      memberPinLabel: 'رمز PIN / الكود',
      memberPinPlaceholder: 'مثال: 1234',
      memberRoleLabel: 'الدور',
      addMemberBtn: 'إضافة عضو',
      invitesTitle: 'دعوات البريد الإلكتروني (Google / كلمة مرور)',
      invitesSubtitle:
        'أضف بريد المالك المشارك أو الجارد؛ يمكن تعيين كلمة مرور مبدئية أو إرسال رابط تعيين كلمة المرور.',
      inviteEmailLabel: 'البريد الإلكتروني',
      inviteEmailPlaceholder: 'user@company.com',
      inviteNameLabel: 'الاسم (اختياري)',
      inviteNamePlaceholder: 'مثال: شريك الإدارة',
      invitePasswordLabel: 'كلمة مرور مبدئية (اختياري - 6 خانات فأكثر)',
      invitePasswordPlaceholder: '••••••••',
      addInviteBtn: 'حفظ وإضافة الدعوة',
      sendPasswordResetBtn: 'إرسال إعادة تعيين كلمة المرور',
      catalogTitle: 'كتالوج الأصناف والرفوف المشترك',
      catalogSubtitle:
        'ابحث عن أي صنف، عدّل الرف/الموقع لصنف واحد أو لمجموعة أصناف محددة دفعة واحدة، أو استورد ملف Excel.',
      importCatalogBtn: 'استيراد كتالوج (Excel / CSV)',
      exportCatalogBtn: 'تصدير الكتالوج (Excel)',
      bulkShelfPlaceholder: 'أدخل الرف للمحددين (مثال: الرف 1 أو A-2)...',
      applyBulkShelfBtn: 'تعيين الرف للمحددين',
      selectAllLabel: 'تحديد الكل',
      deleteSelectedBtn: 'مسح المحددة',
      confirmDeleteSelectedBtn: (count) => `تأكيد مسح (${count})`,
      deletedSelectedToast: (count) => `تم مسح ${count} صنف من الكتالوج و Firebase.`,
      selectedCount: (count) => `${count} صنف محدد`,
      addCatalogItemTitle: 'إضافة / تحديث صنف يدوياً',
      catalogSearchPlaceholder: 'ابحث بالباركود أو الاسم أو الرف...',
      categoriesTitle: 'إدارة التصنيفات',
      catNameArLabel: 'الاسم بالعربي',
      catNameEnLabel: 'الاسم بالإنجليزي',
      addCategoryBtn: 'إضافة تصنيف',
      confirmDeleteAction: 'تأكيد الحذف',
      cancelAction: 'تراجع',
    },
  },
  en: {
    appName: 'Elite Stock',
    appSubtitle: 'Rapid Barcode Stocktaking & Location Control',
    langToggle: 'عربي',
    langToggleAria: 'التبديل إلى العربية',
    themeToDark: 'Dark mode',
    themeToLight: 'Light mode',
    roles: {
      owner: 'Owner',
      counter: 'Counter',
    },
    tabs: {
      quickCount: 'Quick Count',
      comparison: 'Comparison',
      ownerDashboard: 'Owner Panel',
    },
    header: {
      activeSession: 'Active Session',
      noActiveSession: 'No Active Session',
      archivedBadge: 'Archived (7 days)',
      switchUser: 'Switch User',
      signOut: 'Sign Out',
      online: 'Online',
      offline: 'Offline',
      synced: 'Cloud Synced',
      syncing: 'Syncing...',
      pendingSync: (count) => `Pending upload (${count})`,
    },
    login: {
      title: 'Sign in to Elite Stock',
      subtitle: 'Real-time barcode stocktaking, shelf locations, and variance comparison',
      teamTab: 'Counter Sign In (PIN)',
      ownerTab: 'Owner / Admin Sign In',
      pinModeLabel: 'Enter username and PIN or secret code',
      secretCodePlaceholder: 'Secret code (e.g., 1234)',
      usernameLabel: 'Username (optional with unique PIN)',
      usernamePlaceholder: 'e.g., Ahmed',
      pinLabel: 'PIN / Secret Code',
      pinPlaceholder: 'Enter PIN...',
      teamSignInBtn: 'Start Counting',
      googleSignInBtn: 'Continue with Google',
      emailDivider: 'Or sign in with email & password',
      emailLabel: 'Email Address',
      emailPlaceholder: 'name@company.com',
      passwordLabel: 'Password',
      passwordPlaceholder: '••••••••',
      showPasswordAria: 'Show password',
      hidePasswordAria: 'Hide password',
      forgotPasswordBtn: 'Forgot password? / Reset',
      resetPasswordTitle: 'Reset Password',
      resetPasswordHint: 'Enter your email address to receive a password reset link.',
      sendResetBtn: 'Send Reset Link',
      resetSentMsg: (email) => `Password reset email sent to ${email}.`,
      resetErrorMsg: 'Could not send reset email. Check the email address.',
      emailSignInBtn: 'Sign In with Email',
      ownerHint: 'Bootstrapped owner or team emails authorized in the Owner Panel.',
      invalidPinError: 'Invalid username or PIN code.',
      inactiveAccountError: 'This account has been deactivated by the owner.',
      notAuthorizedEmailError:
        'This email is not authorized yet. Ask the owner to add it in the Owner Panel.',
      invalidEmailCredsError: 'Invalid email or password.',
      popupClosedError: 'Google sign-in popup was closed before finishing.',
      signingIn: 'Signing in...',
      assignedSessionBadgeLabel: 'Assigned Store / Session',
      assignedSessionsBadgeLabel: 'Assigned Stores / Sessions',
    },
    camera: {
      openButton: 'Open Camera to Scan Barcode',
      modalTitle: 'Rear Camera Barcode Scanner',
      guideHint: 'Align barcode on the red center line to scan automatically',
      close: 'Close',
      switchCamera: 'Switch Camera',
      torchOn: 'Flash On',
      torchOff: 'Flash Off',
      starting: 'Starting rear camera...',
      permissionError: 'Camera permission denied. Allow access or use manual/laser entry.',
      notSupportedError: 'Camera unavailable. Use manual input or a laser barcode scanner.',
    },
    quickCount: {
      noSessionTitle: 'No active stocktake session',
      noSessionBody:
        'Create or activate a session from the Owner Panel to begin scanning items.',
      noAssignedSessionTitle: 'No stores or sessions assigned to you yet',
      noAssignedSessionBody:
        'Ask the Owner to assign your user account to a session from the Owner Panel.',
      switchStoreLabel: 'Your Assigned Store / Session',
      archivedBanner: 'This session is archived (read & export only).',
      preStockBannerTitle: (count, fileName) =>
        `Previous stock file loaded (${count.toLocaleString('en-US')} SKU-locations${
          fileName ? ` — ${fileName}` : ''
        })`,
      preStockBannerEmpty:
        'No pre-stocktake Excel uploaded for this session yet (upload here or in Owner Panel).',
      uploadPreStockBtn: 'Upload Pre-Stock Excel',
      barcodeLabel: 'Barcode (Laser Scanner or Manual Entry)',
      barcodePlaceholder: 'Scan or type barcode and press Enter...',
      lookupBtn: 'Lookup',
      itemFoundBadge: 'Catalog Item',
      preStockMatchBadge: 'Listed in Pre-Stocktake File',
      multiLocationTitle: (count) => `Item found in ${count} different locations`,
      multiLocationPrompt: 'Select the location you are counting, then enter the quantity:',
      systemQtyLabel: 'Previous File Qty',
      shelfBadgePrefix: 'Location / Shelf',
      shelfLabel: 'Location / Shelf',
      shelfPlaceholder: 'e.g., Shelf 1 or A-2',
      categoryLabel: 'Category',
      expiryLabel: 'Expiry Date',
      expiryRequiredNote: 'Required for this session',
      unknownItemTitle: 'Item not found in pre-stock file or catalog',
      unknownItemHint: 'Enter optional name, location, and counted quantity.',
      itemNameLabel: 'Item Name',
      itemNamePlaceholder: 'Enter item name...',
      qtyLabel: 'Counted Quantity',
      saveBtn: 'Save Count',
      cancelBtn: 'Cancel',
      savedToast: (name, qty) => `Saved (${qty}) for: ${name}`,
      searchPlaceholder: 'Search barcode, name, or location...',
      allCategories: 'All',
      myItemsOnly: 'My Counts',
      allItems: 'All Counters',
      sessionFilterLabel: 'Filter by Session / Store',
      allSessionsFilter: 'All Sessions',
      storeBadgePrefix: 'Store',
      exportExcelBtn: 'Export My Counts (Excel)',
      exportAllBtn: 'Export All (Excel)',
      emptyItems: 'No items counted in this session yet.',
      countedByLabel: 'By',
      readOnlyOtherUser: 'Counted by another user (read-only)',
      unnamedItem: 'Unnamed Item',
      noShelf: 'Unspecified',
      deleteAria: 'Delete item',
    },
    duplicateModal: {
      title: 'Already Counted Item',
      subtitle:
        'This item was already counted in this session & location. Add your new count to it?',
      countedBy: 'Counted by',
      currentQty: 'Current Qty',
      shelfLabel: 'Location / Shelf',
      addQtyLabel: 'Quantity to Add',
      addAndSaveBtn: 'Add & Save Total',
      cancelBtn: 'Cancel',
    },
    comparison: {
      title: 'Stocktaking Comparison (Previous vs. Counted)',
      subtitle:
        'Compare counted items against each store pre-stocktake Excel, or export the consolidated report across all sessions & stores.',
      storeScopeLabel: 'Session / Store Scope',
      allStoresOption: 'All Sessions & Stores (Final Consolidated Comparison)',
      refreshAllStoresBtn: 'Refresh All Stores',
      uploadSystemBtn: 'Import Previous Stock (Excel)',
      replaceSystemBtn: 'Replace System File (Excel)',
      downloadSampleBtn: 'Sample (.xlsx)',
      clearSystemBtn: 'Clear System File',
      exportComparisonBtn: 'Download Comparison (Excel .xlsx)',
      exportAllComparisonBtn: 'Download Final Comparison (All Stores .xlsx)',
      loadedSystemInfo: (count, fileName) =>
        `Linked ${count.toLocaleString('en-US')} rows from (${fileName || 'System'})`,
      noSystemInfo: 'Upload an Excel file with previous items & locations to compare.',
      summary: {
        total: 'Total',
        matched: 'Matched',
        shortage: 'Shortage',
        surplus: 'Surplus',
        unlisted: 'Unlisted',
      },
      filters: {
        all: 'All',
        variances: 'Variances Only',
        shortage: 'Shortage',
        surplus: 'Surplus',
        matched: 'Matched',
        unlisted: 'Unlisted',
      },
      shelfFilterAll: 'All Locations / Shelves',
      userFilterAll: 'All Counters',
      searchPlaceholder: 'Search barcode, name, location, or counter...',
      columns: {
        barcode: 'Barcode',
        name: 'Item Name',
        shelf: 'Location / Shelf',
        category: 'Category',
        systemQty: 'System Qty',
        countedQty: 'Counted Qty',
        difference: 'Difference',
        status: 'Status',
        users: 'User',
      },
      statusLabels: {
        matched: 'Matched',
        shortage: 'Shortage',
        surplus: 'Surplus',
        unlisted: 'Unlisted in System',
      },
      emptyTitle: 'No comparison rows yet',
      emptyBody: 'Upload a pre-stocktake Excel file or count items in the session.',
    },
    owner: {
      sessionsTab: 'Sessions & Pre-Stock File',
      teamTab: 'Team & Access',
      catalogTab: 'Catalog & Shelves',
      categoriesTab: 'Categories',
      createSessionTitle: 'Create New Stocktake Session',
      clientNameLabel: 'Store / Client Name',
      clientNamePlaceholder: 'e.g., Elite Pharmacy - Branch 1',
      requireExpiryLabel: 'Require Expiry Date',
      unknownModeLabel: 'When scanning an unlisted item:',
      unknownModeSkip: 'Allow direct quantity & location entry without requiring name',
      unknownModePrompt: 'Prompt for item name before saving',
      defaultCategoryLabel: 'Default Category',
      assignedUsersLabel: 'Assigned Users for This Session',
      assignedUsersHint:
        'Select which counters are allowed to view this store and count in this session.',
      sessionUsersCreateTitle: 'Create Users for This Session (Session-Bound)',
      sessionUsersCreateHint:
        'Add each counter name and PIN here to create and bind them directly to this session.',
      addSessionUserRowBtn: '+ Add Another User to Session',
      sessionUserNamePlaceholder: 'Username (e.g., User 1)',
      sessionUserPinPlaceholder: 'PIN / Code (e.g., 1111)',
      existingGlobalUsersLabel: 'Or link existing general users:',
      sessionScopedUserBadge: 'Session-bound',
      globalUserBadge: 'General user',
      addAndLinkUserBtn: 'Create & Link to Session',
      duplicateUserError: 'A user with the same name and PIN already exists.',
      incompleteUserRowError: 'Please enter both Name and PIN for every added user.',
      noTeamCountersHint: 'Create session users above or add general users in Team & Access.',
      unassignedBadge: 'No users assigned yet',
      assignedToPrefix: 'Assigned',
      editSessionBtn: 'Edit Session & Users',
      saveSessionChangesBtn: 'Save Changes',
      createSessionBtn: 'Create Session & Users & Activate',
      preStockSectionTitle: 'Pre-Stocktake Excel File for Active Session (with Locations)',
      preStockSectionDesc:
        'Upload an Excel file using the unified order (Barcode, Item Name, Location / Shelf, System Qty...). Counters will immediately see each item location when scanning.',
      uploadPreStockExcelBtn: 'Upload / Update Pre-Stock Excel',
      downloadSampleExcelBtn: 'Unified Template (.xlsx)',
      clearPreStockBtn: 'Clear Session Pre-Stock File',
      preStockLoadedStatus: (count, fileName) =>
        `Loaded for active session: ${count.toLocaleString('en-US')} rows (${fileName || 'Excel'})`,
      preStockNoneStatus: 'No pre-stocktake Excel uploaded for the active session yet.',
      activeSessionsTitle: 'Active Sessions',
      archivedSessionsTitle: 'Archived Sessions (Retained 7 Days)',
      selectActiveBtn: 'Activate',
      activeNowBadge: 'Active Now',
      finishArchiveBtn: 'Finish & Archive',
      reopenBtn: 'Reopen',
      deleteSessionBtn: 'Delete',
      exportSessionExcelBtn: 'Export (Excel)',
      teamPinTitle: 'Quick Team Accounts (Name + PIN)',
      teamPinSubtitle: 'Synced across devices for rapid counter sign-in without email.',
      memberNameLabel: 'Name',
      memberNamePlaceholder: 'e.g., Mohammed',
      memberPinLabel: 'PIN / Code',
      memberPinPlaceholder: 'e.g., 1234',
      memberRoleLabel: 'Role',
      addMemberBtn: 'Add Member',
      invitesTitle: 'Email Invites (Google / Password)',
      invitesSubtitle:
        'Add co-owners or counters by email; optionally set an initial password or send password reset.',
      inviteEmailLabel: 'Email Address',
      inviteEmailPlaceholder: 'user@company.com',
      inviteNameLabel: 'Name (optional)',
      inviteNamePlaceholder: 'e.g., Operations Partner',
      invitePasswordLabel: 'Initial Password (optional - 6+ chars)',
      invitePasswordPlaceholder: '••••••••',
      addInviteBtn: 'Save & Add Invite',
      sendPasswordResetBtn: 'Send Password Reset',
      catalogTitle: 'Shared SKU Catalog & Shelves',
      catalogSubtitle:
        'Search SKUs, assign shelf/location individually or in bulk, or import/export Excel.',
      importCatalogBtn: 'Import Catalog (Excel / CSV)',
      exportCatalogBtn: 'Export Catalog (Excel)',
      bulkShelfPlaceholder: 'Shelf for selected (e.g., Shelf 1 or A-2)...',
      applyBulkShelfBtn: 'Assign Shelf to Selected',
      selectAllLabel: 'Select All',
      deleteSelectedBtn: 'Delete Selected',
      confirmDeleteSelectedBtn: (count) => `Confirm Delete (${count})`,
      deletedSelectedToast: (count) => `Deleted ${count} SKUs from catalog and Firebase.`,
      selectedCount: (count) => `${count} selected`,
      addCatalogItemTitle: 'Add / Update Catalog SKU',
      catalogSearchPlaceholder: 'Search barcode, name, or shelf...',
      categoriesTitle: 'Manage Categories',
      catNameArLabel: 'Arabic Name',
      catNameEnLabel: 'English Name',
      addCategoryBtn: 'Add Category',
      confirmDeleteAction: 'Confirm Delete',
      cancelAction: 'Cancel',
    },
  },
};
