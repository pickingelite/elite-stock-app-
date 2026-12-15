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
    supervisor: string;
    viewer: string;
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
    notificationsTitle: string;
    noNotifications: string;
    markAllRead: string;
    completedBannerText: (userName: string, storeName: string) => string;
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
  picture: {
    label: string;
    uploadBtn: string;
    changeBtn: string;
    removeBtn: string;
    previewTitle: string;
    compressError: string;
    excelPicturesBtn: (withPhotosCount: number, totalCount: number) => string;
    excelPicturesTitle: string;
    excelPicturesHint: string;
    searchPicturesPlaceholder: string;
    updatedToast: string;
    noPicture: string;
    closePreview: string;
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
    assignedShelvesBanner: string;
    assignedShelfActiveHint: string;
    dedicatedListTitle: string;
    dedicatedListSubtitle: (count: number, fileName: string) => string;
    dedicatedFilterAllShelves: string;
    dedicatedFilterAllStatus: string;
    dedicatedFilterPending: string;
    dedicatedFilterCounted: string;
    dedicatedNotInFileWarning: string;
    dedicatedCountedBadge: string;
    dedicatedPendingBadge: string;
    dedicatedSaveQtyBtn: string;
    dedicatedZeroStockBtn: string;
    sessionExcelListTitle: string;
    sessionExcelListSubtitle: (count: number, fileName: string, shelfScope?: string) => string;
    sessionExcelEmptyFiltered: string;
    ownerSystemQtyBadge: string;
    ownerTeamCountedBadge: string;
    myExcelLoadedTitle: (count: number, fileName: string) => string;
    myExcelEmptyTitle: string;
    uploadMyExcelBtn: string;
    replaceMyExcelBtn: string;
    addChecklistItemBtn: string;
    addChecklistItemTitle: string;
    addChecklistSaveBtn: string;
    addedItemBadge: string;
    deleteChecklistAria: string;
    completeStocktakeBtn: string;
    completingStocktakeBtn: string;
    completeStocktakeHint: string;
    completeStocktakeDoneMsg: (userName: string, storeName: string) => string;
    excelPermissionDisabledHint: string;
    awaitingNewExcelTitle: string;
    awaitingNewExcelBody: string;
    clearAllBtn: string;
    clearFilteredBtn: string;
    clearRecordsConfirm: (count: number, isFiltered: boolean) => string;
    resetFiltersBtn: string;
    clearedRecordsToast: (count: number) => string;
    completeConfirmTitle: string;
    completeConfirmMessage: string;
    completeConfirmYes: string;
    viewerReadOnlyHint: string;
    supervisorEditHint: string;
    autoSystemQtyOnScan: string;
    paginationPrev: string;
    paginationNext: string;
    paginationPageOf: (page: number, totalPages: number, totalRows: number) => string;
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
    reUploadHint: string;
    reUploadSuccessToast: (count: number, fileName: string) => string;
    uploadSummaryWithCounted: (params: {
      fileName: string;
      totalRows: number;
      updatedCounted: number;
      matchedCount: number;
      varianceCount: number;
      storesCount: number;
    }) => string;
    uploadSummaryNoCounted: (fileName: string, totalRows: number, storesCount: number) => string;
    loadedSystemInfo: (count: number, fileName: string) => string;
    noSystemInfo: string;
    summary: {
      total: string;
      matched: string;
      shortage: string;
      surplus: string;
      unlisted: string;
      reconciled: string;
    };
    filters: {
      all: string;
      variances: string;
      shortage: string;
      surplus: string;
      matched: string;
      unlisted: string;
      reconciledOnly: string;
      unreconciledOnly: string;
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
      reconciled: string;
      notes: string;
    };
    statusLabels: {
      matched: string;
      shortage: string;
      surplus: string;
      unlisted: string;
    };
    reconciledYes: string;
    reconciledNo: string;
    ownerOnlyMatchHint: string;
    notesPlaceholder: string;
    emptyTitle: string;
    emptyBody: string;
    deleteRowAria: string;
    confirmDeleteRowBtn: string;
    deletedRowToast: (label: string) => string;
    clearFilteredBtn: string;
    clearFilteredConfirm: (count: number, isFiltered: boolean) => string;
    clearedBatchToast: (count: number) => string;
    resetFiltersBtn: string;
    readOnlyViewerHint: string;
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
    locationModeLabel: string;
    locationUnrestricted: string;
    locationRestricted: string;
    selectUserShelvesHint: string;
    noExcelShelvesNotice: string;
    noShelvesInExcelNotice: string;
    uploadExcelForShelvesBtn: string;
    copyActiveExcelBtn: (count: number, fileName: string) => string;
    excelAttachedForSession: (count: number, fileName: string, shelvesCount: number) => string;
    shelvesSelectedBadge: (shelves: string[]) => string;
    uploadUserExcelBtn: string;
    replaceUserExcelBtn: string;
    removeUserExcelBtn: string;
    userExcelAttachedBadge: (count: number, fileName: string, shelvesCount: number) => string;
    canUploadExcelLabel: string;
    yesLabel: string;
    noLabel: string;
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
    cancelSessionBtn: string;
    cancelSessionModalTitle: string;
    cancelSessionModalHint: (storeName: string) => string;
    cancelSessionPasswordLabel: string;
    cancelSessionPasswordPlaceholder: string;
    cancelSessionWrongPassword: string;
    cancelSessionNoPasswordNotice: string;
    cancelSessionConfirmBtn: string;
    securityPasswordTitle: string;
    securityPasswordHint: string;
    securityPasswordInputLabel: string;
    securityPasswordPlaceholder: string;
    securityPasswordSaveBtn: string;
    securityPasswordSavedToast: string;
    securityPasswordMinLengthError: string;
    securityPasswordConfiguredBadge: string;
    securityPasswordUnsetBadge: string;
    exportUserExcelBtn: string;
    invitePasswordMinError: string;
    inviteAuthWrongPasswordError: string;
    inviteEmailPasswordHint: string;
    permissionsMatrixTitle: string;
    permissionsViewGroupTitle: string;
    permissionsActionGroupTitle: string;
    editPermissionsBtn: string;
    savePermissionsBtn: string;
    permissionsSummaryBadge: (enabledCount: number, totalCount: number) => string;
    permissionsLabels: Record<
      | 'viewQuickCount'
      | 'viewComparison'
      | 'viewOwnerDashboard'
      | 'viewSystemQty'
      | 'canCountItems'
      | 'canEditDeleteCounts'
      | 'canUploadExcel'
      | 'canReviewComparison'
      | 'canDeleteComparisonRows'
      | 'canExportReports'
      | 'canManageSessions'
      | 'canCancelSessions'
      | 'canManageTeam'
      | 'canManageCatalog',
      string
    >;
    lockedCatalogBadge: string;
    clearLocalCatalogBtn: string;
    secretCodeModalTitle: string;
    secretCodeModalInputLabel: string;
    secretCodeModalPlaceholder: string;
    secretCodeWrongError: string;
    secretCodeDefaultHint: string;
    secretCodeConfirmBtn: string;
    secretCodeActionReplaceExcel: string;
    secretCodeActionClearCatalog: string;
    secretCodeActionZeroOrDelete: string;
    catalogSecretCodeBtn: string;
    catalogSecretCodeModalTitle: string;
    catalogSecretCodeModalSubtitle: string;
    currentOwnerCodeLabel: string;
    currentOwnerCodePlaceholder: string;
    currentOwnerCodeWrongError: string;
    ownerPinHintNote: string;
    editTreeLocationsHint: string;
  };
  hierarchy: {
    title: string;
    level1Label: string;
    level2Label: string;
    level3Label: string;
    level4Label: string;
    allOption: string;
    resetBtn: string;
    treeTitle: string;
    treeSearchPlaceholder: string;
    treeEmptyHint: string;
    treeSelectedCount: (count: number) => string;
    treeClearBtn: string;
    treeSelectAllBtn: string;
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
      supervisor: 'مشرف / مراجع',
      viewer: 'مشاهدة فقط',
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
      notificationsTitle: 'إشعارات إتمام الجرد',
      noNotifications: 'لا توجد إشعارات جرد جديدة بعد.',
      markAllRead: 'تحديد الكل كمقروء',
      completedBannerText: (userName, storeName) =>
        `تم الجرد من قبل المستخدم ${userName} — ${storeName}`,
    },
    login: {
      title: 'تسجيل الدخول إلى إيليت ستوك',
      subtitle: 'نظام الجرد الفوري بالباركود والمواقع ومقارنة كميات النظام',
      teamTab: 'دخول فريق الجرد (PIN / كود)',
      ownerTab: 'دخول الإدارة والمالك',
      pinModeLabel: 'أدخل الاسم ورمز PIN أو الكود السري',
      secretCodePlaceholder: 'الكود السري (مثال: 1234)',
      usernameLabel: 'اسم المستخدم (اختياري مع الكود المميز)',
      usernamePlaceholder: 'أدخل اسم الجارد...',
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
    picture: {
      label: 'صورة الصنف (Upload Picture)',
      uploadBtn: 'رفع صورة (Upload Picture)',
      changeBtn: 'تغيير الصورة',
      removeBtn: 'حذف الصورة',
      previewTitle: 'معاينة صورة الصنف',
      compressError: 'تعذر قراءة أو ضغط الصورة المختارة. جرّب صورة أخرى.',
      excelPicturesBtn: (withPhotosCount, totalCount) =>
        `صور أصناف الإكسل (${withPhotosCount} / ${totalCount})`,
      excelPicturesTitle: 'صور أصناف ملف الإكسل المرفوع',
      excelPicturesHint:
        'يمكنك رفع أو تحديث صورة لأي صنف من ملف الإكسل المرفوع لتظهر فوراً للجاردين وفي تقرير المقارنة.',
      searchPicturesPlaceholder: 'ابحث بالباركود أو الاسم أو الموقع لإضافة صورة...',
      updatedToast: 'تم حفظ صورة الصنف بنجاح.',
      noPicture: 'بدون صورة',
      closePreview: 'إغلاق',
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
      barcodeLabel: 'الباركود / batch/ barcod (قارئ الليزر أو الإدخال اليدوي)',
      barcodePlaceholder: 'امسح أو اكتب الباركود (batch/ barcod) ثم اضغط Enter...',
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
      assignedShelvesBanner: 'موقع الجرد المخصص لك',
      assignedShelfActiveHint: 'محدد مسبقاً لحسابك في هذه الجلسة',
      dedicatedListTitle: 'قائمة الأصناف والمواقع المخصصة لك',
      dedicatedListSubtitle: (count, fileName) =>
        `معروض لك فقط ${count.toLocaleString('en-US')} صنف/موقع من ملفك (${fileName}) — أدخل الكمية المجردة الفعلية لكل صنف`,
      dedicatedFilterAllShelves: 'كل المواقع المخصصة',
      dedicatedFilterAllStatus: 'الكل',
      dedicatedFilterPending: 'لم يُجرد بعد',
      dedicatedFilterCounted: 'تم جرده',
      dedicatedNotInFileWarning: 'هذا الباركود غير مدرج في ملف Excel المخصص لك في هذه الجلسة.',
      dedicatedCountedBadge: 'تم الجرد',
      dedicatedPendingBadge: 'بانتظار الجرد',
      dedicatedSaveQtyBtn: 'حفظ الكمية',
      dedicatedZeroStockBtn: 'غير متوفر (0)',
      sessionExcelListTitle: 'أصناف ملف الإكسل المرفوعة في هذه الجلسة',
      sessionExcelListSubtitle: (count, fileName, shelfScope) =>
        `معروض ${count.toLocaleString('en-US')} صنف/موقع${
          shelfScope ? ` في (${shelfScope})` : ''
        }${fileName ? ` من ملف (${fileName})` : ''} — أدخل الكمية المجردة الفعلية لكل صنف`,
      sessionExcelEmptyFiltered: 'لا توجد أصناف مطابقة للبحث أو الفلتر الحالي.',
      ownerSystemQtyBadge: 'كمية النظام',
      ownerTeamCountedBadge: 'مجرود بالجلسة',
      myExcelLoadedTitle: (count, fileName) =>
        `ملف Excel الخاص بك محمّل (${count.toLocaleString('en-US')} صنف/موقع${
          fileName ? ` — ${fileName}` : ''
        })`,
      myExcelEmptyTitle:
        'ارفع ملف Excel الخاص بك لتظهر لك جميع المواد والمواقع وتُدخل الكميات المتوفرة',
      uploadMyExcelBtn: 'رفع ملف Excel الخاص بي',
      replaceMyExcelBtn: 'تحديث / استبدال ملف Excel',
      addChecklistItemBtn: 'إضافة صنف جديد',
      addChecklistItemTitle: 'إضافة صنف جديد (غير موجود بالملف أو على أرض الواقع)',
      addChecklistSaveBtn: 'إضافة وحفظ الصنف',
      addedItemBadge: 'صنف مضاف',
      deleteChecklistAria: 'حذف الصنف من قائمتي',
      completeStocktakeBtn: 'تم الجرد',
      completingStocktakeBtn: 'جارٍ الإرسال...',
      completeStocktakeHint:
        'بعد مراجعة الأصناف وإدخال الكميات الفعلية، اضغط «تم الجرد» لإرسال النتيجة وإشعار المالك.',
      completeStocktakeDoneMsg: (userName, storeName) =>
        `تم الجرد بنجاح وإرسال إشعار للمالك باسم ${userName} (${storeName}).`,
      excelPermissionDisabledHint:
        'رفع ملف Excel يتم من قِبل المالك فقط — بانتظار ملف الجرد المرسل لحسابك.',
      awaitingNewExcelTitle: 'تم إرسال الجرد بنجاح، بانتظار ملف Excel جديد من المالك',
      awaitingNewExcelBody:
        'تم إغلاق دفعة الجرد الحالية وإشعار المالك بالنتائج. ستظهر القائمة الجديدة تلقائياً فور رفع ملف Excel جديد.',
      clearAllBtn: 'مسح الكل',
      clearFilteredBtn: 'مسح حسب الفلتر',
      clearRecordsConfirm: (count, isFiltered) =>
        isFiltered
          ? `تأكيد مسح (${count}) حسب الفلتر`
          : `تأكيد مسح الكل (${count})`,
      resetFiltersBtn: 'إلغاء الفلتر',
      clearedRecordsToast: (count) => `تم مسح ${count} سجل من قائمة الجرد بنجاح.`,
      completeConfirmTitle: 'تأكيد إتمام الجرد وترحيل البيانات',
      completeConfirmMessage:
        'هل أنت متأكد من إتمام الجرد وترحيل البيانات؟ لا يمكن التعديل بعد الإرسال',
      completeConfirmYes: 'نعم، تأكيد وترحيل الجرد',
      viewerReadOnlyHint: 'صلاحية «مشاهدة فقط» — يمكنك استعراض الكميات المجردة وتقرير المقارنة دون تعديل أو حذف.',
      supervisorEditHint: 'صلاحية «مشرف / مراجع» — يمكنك تعديل الكميات المجردة ومراجعة ومقارنة الجرد.',
      autoSystemQtyOnScan: 'كمية النظام المسجلة',
      paginationPrev: 'السابق',
      paginationNext: 'التالي',
      paginationPageOf: (page, totalPages, totalRows) =>
        `صفحة ${page.toLocaleString('en-US')} من ${totalPages.toLocaleString('en-US')} (${totalRows.toLocaleString('en-US')} سجل)`,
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
      reUploadHint:
        'يمكنك رفع ملف النظام أكثر من مرة (كمية أولية ثم الكمية الصحيحة) — تتحدث كمية النظام ويُعاد حساب الفرق تلقائياً دون مسح الكميات المجردة.',
      reUploadSuccessToast: (count, fileName) =>
        `تم تحديث كمية النظام (${count.toLocaleString('en-US')} سجل من ${fileName}) وإعادة حساب الفروقات مع الحفاظ على الكميات المجردة.`,
      uploadSummaryWithCounted: ({
        fileName,
        totalRows,
        updatedCounted,
        matchedCount,
        varianceCount,
        storesCount,
      }) =>
        `تم تحديث «كمية النظام» وإعادة حساب الفروقات لـ ${updatedCounted.toLocaleString('en-US')} صنفاً مجروداً مسبقاً (${matchedCount.toLocaleString('en-US')} مطابق، ${varianceCount.toLocaleString('en-US')} بها فرق) من إجمالي ${totalRows.toLocaleString('en-US')} سجل في ملف (${fileName})${storesCount > 1 ? ` عبر ${storesCount} محلات` : ''}.`,
      uploadSummaryNoCounted: (fileName, totalRows, storesCount) =>
        `تم رفع ${totalRows.toLocaleString('en-US')} سجل من ملف (${fileName})${storesCount > 1 ? ` عبر ${storesCount} محلات` : ''} وتحديث «كمية النظام» وحساب الفروقات تلقائياً.`,
      loadedSystemInfo: (count, fileName) =>
        `تم ربط ${count.toLocaleString('en-US')} سجل من ملف (${fileName || 'النظام'})`,
      noSystemInfo: 'ارفع ملف Excel بالأصناف السابقة والمواقع للبدء بالمقارنة الدقيقة.',
      summary: {
        total: 'الإجمالي',
        matched: 'مطابق',
        shortage: 'نقص',
        surplus: 'زيادة',
        unlisted: 'غير مسجل بالنظام',
        reconciled: 'تمت المطابقة',
      },
      filters: {
        all: 'الكل',
        variances: 'الفروقات فقط',
        shortage: 'النقص',
        surplus: 'الزيادة',
        matched: 'المطابق',
        unlisted: 'غير مسجل',
        reconciledOnly: 'تمت المطابقة',
        unreconciledOnly: 'لم تتم المطابقة',
      },
      shelfFilterAll: 'كل الرفوف / المواقع',
      userFilterAll: 'كل المستخدمين',
      searchPlaceholder: 'ابحث بالباركود أو الاسم أو الرف أو المستخدم أو الملاحظات...',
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
        reconciled: 'تم المطابقة',
        notes: 'ملاحظات',
      },
      statusLabels: {
        matched: 'مطابق',
        shortage: 'نقص',
        surplus: 'زيادة',
        unlisted: 'غير مسجل في النظام',
      },
      reconciledYes: 'تم المطابقة',
      reconciledNo: 'بانتظار المطابقة',
      ownerOnlyMatchHint: 'حصري للمالك',
      notesPlaceholder: 'أضف ملاحظة...',
      emptyTitle: 'لا توجد بيانات مقارنة بعد',
      emptyBody: 'ارفع ملف الأصناف السابقة (Excel) أو قم بجرد أصناف في الجلسة لعرض المقارنة.',
      deleteRowAria: 'حذف هذا الصنف من المقارنة',
      confirmDeleteRowBtn: 'تأكيد الحذف',
      deletedRowToast: (label) => `تم حذف (${label}) من المقارنة و Firebase نهائياً.`,
      clearFilteredBtn: 'مسح الكل / المفلتر',
      clearFilteredConfirm: (count, isFiltered) =>
        isFiltered
          ? `سيتم حذف (${count.toLocaleString('en-US')}) صنفاً مطابقاً للفلتر الحالي من المقارنة و Firebase نهائياً — تأكيد المسح؟`
          : `سيتم مسح جميع الأصناف المعروضة (${count.toLocaleString('en-US')} صنفاً) من المقارنة و Firebase نهائياً — تأكيد المسح؟`,
      clearedBatchToast: (count) =>
        `تم حذف ${count.toLocaleString('en-US')} صنفاً من المقارنة و Firebase بنجاح.`,
      resetFiltersBtn: 'إلغاء الفلتر',
      readOnlyViewerHint: 'صلاحية «مشاهدة فقط» — عرض تقرير المقارنة فقط دون إمكانية التعديل أو الحذف.',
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
      locationModeLabel: 'تحديد الموقع',
      locationUnrestricted: 'بدون تحديد موقع',
      locationRestricted: 'مع تحديد الموقع',
      selectUserShelvesHint: 'اختر الموقع / الأرفف المخصصة لهذا المستخدم من ملف الإكسل:',
      noExcelShelvesNotice:
        'لم يُرفع ملف إكسل بعد — ستظهر المواقع والأرفف تلقائياً فور رفع ملف الإكسل.',
      noShelvesInExcelNotice:
        'ملف الإكسل المرفوع لا يحتوي على عمود «الموقع / الرف» بعد.',
      uploadExcelForShelvesBtn: 'رفع ملف الإكسل الآن',
      copyActiveExcelBtn: (count, fileName) =>
        `نسخ ملف الجلسة الحالية (${count} صنف${fileName ? ` — ${fileName}` : ''})`,
      excelAttachedForSession: (count, fileName, shelvesCount) =>
        `ملف مرفق للجلسة: ${fileName} (${count} صنف، ${shelvesCount} موقع)`,
      shelvesSelectedBadge: (shelves) =>
        shelves.length > 0 ? `المواقع: ${shelves.join('، ')}` : 'لم يُختر موقع بعد',
      uploadUserExcelBtn: 'رفع ملف Excel خاص',
      replaceUserExcelBtn: 'تغيير ملف Excel',
      removeUserExcelBtn: 'إزالة الملف',
      userExcelAttachedBadge: (count, fileName, shelvesCount) =>
        `ملف خاص: ${fileName} (${count} صنف، ${shelvesCount} موقع)`,
      canUploadExcelLabel: 'السماح برفع ملف Excel',
      yesLabel: 'نعم',
      noLabel: 'لا',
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
      cancelSessionBtn: 'إلغاء الجلسة بالكامل',
      cancelSessionModalTitle: 'تأكيد إلغاء الجلسة بالكامل',
      cancelSessionModalHint: (storeName) =>
        `تحذير: سيؤدي إلغاء جلسة «${storeName}» إلى حذف جميع سجلات الجرد وملفات النظام والمراجعة المرتبطة بها نهائياً.`,
      cancelSessionPasswordLabel: 'أدخل كود المالك السري',
      cancelSessionPasswordPlaceholder: 'أدخل كود المالك السري (الافتراضي 0000)...',
      cancelSessionWrongPassword: 'كود المالك السري غير صحيح — تم إيقاف الإجراء.',
      cancelSessionNoPasswordNotice:
        'الكود السري الافتراضي للمالك هو (0000) حتى تقوم بتغييره من إعدادات لوحة المالك.',
      cancelSessionConfirmBtn: 'تأكيد وإلغاء الجلسة بالكامل',
      securityPasswordTitle: 'كود المالك السري لحماية الكتالوج والجلسات',
      securityPasswordHint:
        'يُطلب كود المالك السري قبل حذف الكتالوج المحلي أو استبدال ملف الإكسل أو تصفير الكميات أو إلغاء الجلسات. الكود الافتراضي هو 0000 حتى تغيّره المالكة.',
      securityPasswordInputLabel: 'تعيين / تغيير كود المالك السري (4 خانات فأكثر)',
      securityPasswordPlaceholder: 'أدخل كود المالك السري الجديد...',
      securityPasswordSaveBtn: 'حفظ كود المالك',
      securityPasswordSavedToast: 'تم حفظ كود المالك السري بنجاح.',
      securityPasswordMinLengthError: 'يجب أن يكون كود المالك 4 خانات على الأقل.',
      securityPasswordConfiguredBadge: 'كود مخصص مُفعّل 🔒',
      securityPasswordUnsetBadge: 'الكود الافتراضي (0000) 🔒',
      exportUserExcelBtn: 'تصدير جرد المستخدم (Excel)',
      invitePasswordMinError: 'كلمة مرور الحساب يجب أن تكون 6 أحرف/أرقام على الأقل (أو اتركها فارغة للدخول بحساب Google).',
      inviteAuthWrongPasswordError:
        'هذا البريد مسجّل مسبقاً بكلمة مرور مختلفة — اضغط «إرسال إعادة تعيين كلمة المرور» لتغييرها.',
      inviteEmailPasswordHint:
        'إذا أدخلت كلمة مرور (6 أحرف فأكثر)، يستطيع المستخدم الدخول فوراً بالبريد وكلمة المرور دون انتظار Google.',
      permissionsMatrixTitle: 'تحديد الصلاحيات والخيارات (ضع علامة ✓ أمام ما يُسمح للمستخدم برؤيته أو فعله)',
      permissionsViewGroupTitle: 'ما يراه المستخدم (الشاشات والبيانات)',
      permissionsActionGroupTitle: 'ما يقدر المستخدم فعله (الإجراءات)',
      editPermissionsBtn: 'تعديل الصلاحيات',
      savePermissionsBtn: 'حفظ الصلاحيات',
      permissionsSummaryBadge: (enabledCount, totalCount) =>
        `${enabledCount} / ${totalCount} صلاحية`,
      permissionsLabels: {
        viewQuickCount: 'عرض شاشة «الجرد السريع»',
        viewComparison: 'عرض شاشة «مقارنة الجرد»',
        viewOwnerDashboard: 'عرض لوحة «إدارة المالك»',
        viewSystemQty: 'رؤية «كمية النظام» والفروقات',
        canCountItems: 'مسح وإدخال كميات الجرد',
        canEditDeleteCounts: 'تعديل أو حذف الكميات المجردة',
        canUploadExcel: 'رفع / تحديث ملفات Excel',
        canReviewComparison: 'تأكيد المطابقة وكتابة الملاحظات',
        canDeleteComparisonRows: 'حذف صفوف أو مسح فلتر المقارنة',
        canExportReports: 'تصدير تقارير Excel',
        canManageSessions: 'إنشاء وتعديل وأرشفة الجلسات',
        canCancelSessions: 'إلغاء الجلسة بالكامل',
        canManageTeam: 'إدارة الفريق والصلاحيات والدعوات',
        canManageCatalog: 'إدارة الكتالوج والأقسام',
      },
      lockedCatalogBadge: 'كتالوج معتمد ومقفل بكود المالك 🔒',
      clearLocalCatalogBtn: 'حذف الكتالوج المحلي بالكامل',
      secretCodeModalTitle: 'التحقق بكود المالك السري',
      secretCodeModalInputLabel: 'أدخل كود المالك السري للمتابعة',
      secretCodeModalPlaceholder: 'أدخل الكود السري...',
      secretCodeWrongError: 'كود المالك السري غير صحيح — تم رفض الإجراء.',
      secretCodeDefaultHint: 'تنبيه: الكود الافتراضي للمالك هو (0000) ما لم تقم بتغييره من إعدادات لوحة المالك.',
      secretCodeConfirmBtn: 'تحقق وتنفيذ الإجراء',
      secretCodeActionReplaceExcel: 'استبدال ملف الإكسل / الكتالوج المعتمد الحالي بملف جديد',
      secretCodeActionClearCatalog: 'مسح ملف النظام / الكتالوج المحلي بالكامل',
      secretCodeActionZeroOrDelete: 'حذف الأصناف أو تصفير الكميات المجردة',
      catalogSecretCodeBtn: 'تعيين / تغيير كود المالك السري',
      catalogSecretCodeModalTitle: 'تعيين / تغيير كود المالك السري',
      catalogSecretCodeModalSubtitle:
        'تحقق أولاً من رمز PIN الخاص بالمالك أو كود المالك الحالي، ثم أدخل الكود السري الجديد لقفل الكتالوج والجلسات.',
      currentOwnerCodeLabel: 'رمز المالك الحالي (PIN أو الكود السري)',
      currentOwnerCodePlaceholder: 'أدخل PIN المالك أو الكود الحالي (الافتراضي 0000)...',
      currentOwnerCodeWrongError: 'رمز المالك أو الكود الحالي غير صحيح.',
      ownerPinHintNote: 'يعمل التحقق برمز PIN الخاص بالمالك أو بكود المالك السري المعتمد.',
      editTreeLocationsHint: 'تعديل المواقع عبر شجرة الاختيار التفاعلية',
    },
    hierarchy: {
      title: 'التصفية الهرمية الحية (4 مستويات)',
      level1Label: '1. التصنيف الفعلي (Actual Category)',
      level2Label: '2. الموقع الفعلي (Actual Location)',
      level3Label: '3. موقع Trax (Trax location)',
      level4Label: '4. الرف (bin)',
      allOption: 'الكل',
      resetBtn: 'إعادة ضبط التسلسل',
      treeTitle: 'شجرة اختيار المواقع والرفوف المخصصة للجارد',
      treeSearchPlaceholder: 'ابحث عن تصنيف أو موقع أو رف bin...',
      treeEmptyHint: 'ارفع ملف إكسل (أو كتالوج) ليتم استخراج شجرة المواقع والرفوف تلقائياً.',
      treeSelectedCount: (count) =>
        count > 0 ? `تم تحديد ${count} موقع/رف bin` : 'بدون تقييد (كامل المستودع)',
      treeClearBtn: 'مسح التحديد',
      treeSelectAllBtn: 'تحديد الكل',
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
      supervisor: 'Supervisor / Reviewer',
      viewer: 'View Only',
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
      notificationsTitle: 'Stocktake Completion Alerts',
      noNotifications: 'No stocktake completion alerts yet.',
      markAllRead: 'Mark All Read',
      completedBannerText: (userName, storeName) =>
        `Stocktake completed by ${userName} — ${storeName}`,
    },
    login: {
      title: 'Sign in to Elite Stock',
      subtitle: 'Real-time barcode stocktaking, shelf locations, and variance comparison',
      teamTab: 'Counter Sign In (PIN)',
      ownerTab: 'Owner / Admin Sign In',
      pinModeLabel: 'Enter username and PIN or secret code',
      secretCodePlaceholder: 'Secret code (e.g., 1234)',
      usernameLabel: 'Username (optional with unique PIN)',
      usernamePlaceholder: 'Enter counter name...',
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
    picture: {
      label: 'Item Picture (Upload Picture)',
      uploadBtn: 'Upload Picture',
      changeBtn: 'Change Picture',
      removeBtn: 'Remove',
      previewTitle: 'Item Picture Preview',
      compressError: 'Could not read or compress the selected image. Try another file.',
      excelPicturesBtn: (withPhotosCount, totalCount) =>
        `Excel Item Pictures (${withPhotosCount} / ${totalCount})`,
      excelPicturesTitle: 'Uploaded Excel Item Pictures',
      excelPicturesHint:
        'Upload or update a picture for any uploaded Excel row so it shows immediately during stocktaking and in comparison.',
      searchPicturesPlaceholder: 'Search by barcode, name, or location to upload a picture...',
      updatedToast: 'Item picture saved successfully.',
      noPicture: 'No picture',
      closePreview: 'Close',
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
      barcodeLabel: 'Barcode / batch/ barcod (Laser Scanner or Manual Entry)',
      barcodePlaceholder: 'Scan or type barcode (batch/ barcod) and press Enter...',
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
      assignedShelvesBanner: 'Your Assigned Location / Shelf',
      assignedShelfActiveHint: 'Pre-selected for your account in this session',
      dedicatedListTitle: 'Your Assigned Excel Items & Locations',
      dedicatedListSubtitle: (count, fileName) =>
        `Showing only your ${count.toLocaleString('en-US')} assigned row(s) from (${fileName}) — enter actual counted quantities`,
      dedicatedFilterAllShelves: 'All Assigned Locations',
      dedicatedFilterAllStatus: 'All',
      dedicatedFilterPending: 'Not Counted',
      dedicatedFilterCounted: 'Counted',
      dedicatedNotInFileWarning: 'This barcode is not listed in your assigned Excel file for this session.',
      dedicatedCountedBadge: 'Counted',
      dedicatedPendingBadge: 'Pending',
      dedicatedSaveQtyBtn: 'Save Qty',
      dedicatedZeroStockBtn: 'Out of Stock (0)',
      sessionExcelListTitle: 'Uploaded Excel Items in This Session',
      sessionExcelListSubtitle: (count, fileName, shelfScope) =>
        `Showing ${count.toLocaleString('en-US')} item(s)${
          shelfScope ? ` in (${shelfScope})` : ''
        }${fileName ? ` from (${fileName})` : ''} — enter actual counted quantities`,
      sessionExcelEmptyFiltered: 'No items match the current search or filter.',
      ownerSystemQtyBadge: 'System Qty',
      ownerTeamCountedBadge: 'Session Counted',
      myExcelLoadedTitle: (count, fileName) =>
        `Your Excel file is loaded (${count.toLocaleString('en-US')} item(s)${
          fileName ? ` — ${fileName}` : ''
        })`,
      myExcelEmptyTitle:
        'Upload your Excel file to view all items & locations and enter available quantities',
      uploadMyExcelBtn: 'Upload My Excel',
      replaceMyExcelBtn: 'Replace My Excel',
      addChecklistItemBtn: 'Add New Item',
      addChecklistItemTitle: 'Add New Item (Found on Floor / Not in File)',
      addChecklistSaveBtn: 'Add & Save Item',
      addedItemBadge: 'Added Item',
      deleteChecklistAria: 'Delete item from my list',
      completeStocktakeBtn: 'Stocktake Completed',
      completingStocktakeBtn: 'Submitting...',
      completeStocktakeHint:
        'After reviewing items and entering actual counts, tap "Stocktake Completed" to notify the Owner.',
      completeStocktakeDoneMsg: (userName, storeName) =>
        `Stocktake submitted and Owner notified for ${userName} (${storeName}).`,
      excelPermissionDisabledHint:
        'Excel upload is managed by the Owner only — waiting for your assigned stock file.',
      awaitingNewExcelTitle:
        'Stocktake submitted successfully — waiting for a new Excel file from the Owner',
      awaitingNewExcelBody:
        'Your completed batch has been sent to the Owner. New items will appear automatically as soon as a new Excel file is uploaded.',
      clearAllBtn: 'Clear All',
      clearFilteredBtn: 'Clear Filtered',
      clearRecordsConfirm: (count, isFiltered) =>
        isFiltered
          ? `Confirm Clear Filtered (${count})`
          : `Confirm Clear All (${count})`,
      resetFiltersBtn: 'Reset Filters',
      clearedRecordsToast: (count) => `Cleared ${count} counted record(s).`,
      completeConfirmTitle: 'Confirm Stocktake Completion & Submission',
      completeConfirmMessage:
        'Are you sure you want to finish this stocktake and submit the data? You cannot edit after submitting.',
      completeConfirmYes: 'Yes, Confirm & Submit',
      viewerReadOnlyHint: 'View-only access — review counted items and comparison reports without editing.',
      supervisorEditHint: 'Supervisor access — view/edit counted quantities and review stock comparison.',
      autoSystemQtyOnScan: 'Recorded System Qty',
      paginationPrev: 'Previous',
      paginationNext: 'Next',
      paginationPageOf: (page, totalPages, totalRows) =>
        `Page ${page.toLocaleString('en-US')} of ${totalPages.toLocaleString('en-US')} (${totalRows.toLocaleString('en-US')} rows)`,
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
      reUploadHint:
        'You can re-upload the system Excel multiple times (initial then corrected) — system quantities & variances recalculate automatically without clearing counted quantities.',
      reUploadSuccessToast: (count, fileName) =>
        `Updated system quantities (${count.toLocaleString('en-US')} rows from ${fileName}) and recalculated variances while keeping counted quantities.`,
      uploadSummaryWithCounted: ({
        fileName,
        totalRows,
        updatedCounted,
        matchedCount,
        varianceCount,
        storesCount,
      }) =>
        `Updated System Qty & recalculated variances for ${updatedCounted.toLocaleString('en-US')} previously counted item(s) (${matchedCount.toLocaleString('en-US')} matched, ${varianceCount.toLocaleString('en-US')} with variance) out of ${totalRows.toLocaleString('en-US')} row(s) in (${fileName})${storesCount > 1 ? ` across ${storesCount} stores` : ''}.`,
      uploadSummaryNoCounted: (fileName, totalRows, storesCount) =>
        `Uploaded ${totalRows.toLocaleString('en-US')} system row(s) from (${fileName})${storesCount > 1 ? ` across ${storesCount} stores` : ''} and recalculated variances automatically.`,
      loadedSystemInfo: (count, fileName) =>
        `Linked ${count.toLocaleString('en-US')} rows from (${fileName || 'System'})`,
      noSystemInfo: 'Upload an Excel file with previous items & locations to compare.',
      summary: {
        total: 'Total',
        matched: 'Matched',
        shortage: 'Shortage',
        surplus: 'Surplus',
        unlisted: 'Unlisted',
        reconciled: 'Reconciled',
      },
      filters: {
        all: 'All',
        variances: 'Variances Only',
        shortage: 'Shortage',
        surplus: 'Surplus',
        matched: 'Matched',
        unlisted: 'Unlisted',
        reconciledOnly: 'Reconciled',
        unreconciledOnly: 'Not Reconciled',
      },
      shelfFilterAll: 'All Locations / Shelves',
      userFilterAll: 'All Counters',
      searchPlaceholder: 'Search barcode, name, location, counter, or notes...',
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
        reconciled: 'Reconciled',
        notes: 'Notes',
      },
      statusLabels: {
        matched: 'Matched',
        shortage: 'Shortage',
        surplus: 'Surplus',
        unlisted: 'Unlisted in System',
      },
      reconciledYes: 'Reconciled',
      reconciledNo: 'Pending',
      ownerOnlyMatchHint: 'Owner only',
      notesPlaceholder: 'Add note...',
      emptyTitle: 'No comparison rows yet',
      emptyBody: 'Upload a pre-stocktake Excel file or count items in the session.',
      deleteRowAria: 'Delete this row from comparison',
      confirmDeleteRowBtn: 'Confirm Delete',
      deletedRowToast: (label) => `Deleted (${label}) from comparison and Firebase.`,
      clearFilteredBtn: 'Clear All / Filtered',
      clearFilteredConfirm: (count, isFiltered) =>
        isFiltered
          ? `This will permanently delete ${count.toLocaleString('en-US')} filtered item(s) from comparison and Firebase — confirm?`
          : `This will permanently clear all ${count.toLocaleString('en-US')} displayed comparison item(s) from Firebase — confirm?`,
      clearedBatchToast: (count) =>
        `Deleted ${count.toLocaleString('en-US')} comparison item(s) from UI & Firebase.`,
      resetFiltersBtn: 'Reset Filters',
      readOnlyViewerHint: 'View-only access — comparison report is read-only.',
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
      locationModeLabel: 'Location Mode',
      locationUnrestricted: 'Without Location Restriction',
      locationRestricted: 'With Specific Location',
      selectUserShelvesHint: 'Select the shelf/locations from the Excel file for this user:',
      noExcelShelvesNotice:
        'No Excel file uploaded yet — locations/shelves will appear automatically once an Excel file is uploaded.',
      noShelvesInExcelNotice:
        'The uploaded Excel file has no Location / Shelf values yet.',
      uploadExcelForShelvesBtn: 'Upload Excel Now',
      copyActiveExcelBtn: (count, fileName) =>
        `Use Active Session Excel (${count} items${fileName ? ` — ${fileName}` : ''})`,
      excelAttachedForSession: (count, fileName, shelvesCount) =>
        `Session Excel attached: ${fileName} (${count} items, ${shelvesCount} shelves)`,
      shelvesSelectedBadge: (shelves) =>
        shelves.length > 0 ? `Locations: ${shelves.join(', ')}` : 'No location selected yet',
      uploadUserExcelBtn: 'Upload User Excel',
      replaceUserExcelBtn: 'Replace User Excel',
      removeUserExcelBtn: 'Remove File',
      userExcelAttachedBadge: (count, fileName, shelvesCount) =>
        `User Excel: ${fileName} (${count} items, ${shelvesCount} shelves)`,
      canUploadExcelLabel: 'Allow Excel Upload',
      yesLabel: 'Yes',
      noLabel: 'No',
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
      cancelSessionBtn: 'Cancel Session Completely',
      cancelSessionModalTitle: 'Confirm Full Session Cancellation',
      cancelSessionModalHint: (storeName) =>
        `Warning: Cancelling "${storeName}" will permanently delete all counted records, system stock files, and reviews in this session.`,
      cancelSessionPasswordLabel: 'Enter Owner Secret Code',
      cancelSessionPasswordPlaceholder: 'Enter Owner Secret Code (default 0000)...',
      cancelSessionWrongPassword: 'Incorrect Owner Secret Code — action aborted.',
      cancelSessionNoPasswordNotice:
        'Default Owner Secret Code is (0000) until changed in Owner Panel settings.',
      cancelSessionConfirmBtn: 'Confirm & Cancel Session',
      securityPasswordTitle: 'Owner Secret Code (Catalog & Session Lock)',
      securityPasswordHint:
        'Required before deleting local catalog, replacing Excel files, zeroing/clearing counts, or cancelling sessions. Default code is 0000 until changed by the owner.',
      securityPasswordInputLabel: 'Set / Change Owner Secret Code (4+ characters)',
      securityPasswordPlaceholder: 'Enter new Owner Secret Code...',
      securityPasswordSaveBtn: 'Save Owner Code',
      securityPasswordSavedToast: 'Owner Secret Code saved securely.',
      securityPasswordMinLengthError: 'Owner Secret Code must be at least 4 characters.',
      securityPasswordConfiguredBadge: 'Custom Code Active 🔒',
      securityPasswordUnsetBadge: 'Default Code (0000) 🔒',
      exportUserExcelBtn: 'Export User Excel',
      invitePasswordMinError:
        'Account password must be at least 6 characters (or leave blank for Google sign-in).',
      inviteAuthWrongPasswordError:
        'This email already exists with a different password — click "Send Password Reset" to update it.',
      inviteEmailPasswordHint:
        'If you enter a password (6+ characters), the user can sign in immediately with email & password without needing Google.',
      permissionsMatrixTitle: 'Granular Permissions (Check ✓ what this user can view or do)',
      permissionsViewGroupTitle: 'Visibility (Screens & Data)',
      permissionsActionGroupTitle: 'Actions & Controls',
      editPermissionsBtn: 'Edit Permissions',
      savePermissionsBtn: 'Save Permissions',
      permissionsSummaryBadge: (enabledCount, totalCount) =>
        `${enabledCount} / ${totalCount} perms`,
      permissionsLabels: {
        viewQuickCount: 'View "Quick Count" tab',
        viewComparison: 'View "Comparison" tab',
        viewOwnerDashboard: 'View "Owner Panel" tab',
        viewSystemQty: 'View System Qty & variances',
        canCountItems: 'Scan & enter counted quantities',
        canEditDeleteCounts: 'Edit or delete counted records',
        canUploadExcel: 'Upload / replace Excel files',
        canReviewComparison: 'Confirm matches & edit notes',
        canDeleteComparisonRows: 'Delete comparison rows / clear filtered',
        canExportReports: 'Export Excel reports',
        canManageSessions: 'Create, edit & archive sessions',
        canCancelSessions: 'Cancel entire sessions',
        canManageTeam: 'Manage team, permissions & invites',
        canManageCatalog: 'Manage catalog & categories',
      },
      lockedCatalogBadge: 'Approved Catalog · Locked with Owner Code 🔒',
      clearLocalCatalogBtn: 'Clear Local Catalog',
      secretCodeModalTitle: 'Owner Secret Code Required',
      secretCodeModalInputLabel: 'Enter Owner Secret Code to continue',
      secretCodeModalPlaceholder: 'Enter secret code...',
      secretCodeWrongError: 'Incorrect Owner Secret Code — action blocked.',
      secretCodeDefaultHint: 'Note: The default Owner Secret Code is (0000) until changed in Owner Panel settings.',
      secretCodeConfirmBtn: 'Verify & Proceed',
      secretCodeActionReplaceExcel: 'Replace existing approved catalog / Excel file',
      secretCodeActionClearCatalog: 'Clear system stock / local catalog',
      secretCodeActionZeroOrDelete: 'Delete items or zero counted quantities',
      catalogSecretCodeBtn: 'Set / Change Owner Secret Code',
      catalogSecretCodeModalTitle: 'Set / Change Owner Secret Code',
      catalogSecretCodeModalSubtitle:
        'Verify your current Owner PIN or Secret Code first, then set the new Owner Secret Code for locking the catalog and sessions.',
      currentOwnerCodeLabel: 'Current Owner PIN or Secret Code',
      currentOwnerCodePlaceholder: 'Enter Owner PIN or current code (default 0000)...',
      currentOwnerCodeWrongError: 'Current Owner PIN or Secret Code is incorrect.',
      ownerPinHintNote: 'Verification accepts active Owner PINs as well as the Owner Secret Code.',
      editTreeLocationsHint: 'Edit locations via interactive location tree',
    },
    hierarchy: {
      title: 'Live Hierarchical Filter (4 Levels)',
      level1Label: '1. Actual Category',
      level2Label: '2. Actual Location',
      level3Label: '3. Trax location',
      level4Label: '4. bin',
      allOption: 'All',
      resetBtn: 'Reset Hierarchy',
      treeTitle: 'Interactive Location & Bin Tree',
      treeSearchPlaceholder: 'Search category, location, Trax, or bin...',
      treeEmptyHint: 'Upload an Excel file (or catalog) to populate the location & bin tree automatically.',
      treeSelectedCount: (count) =>
        count > 0 ? `${count} bin/location(s) selected` : 'Unrestricted (all locations)',
      treeClearBtn: 'Clear Selection',
      treeSelectAllBtn: 'Select All',
    },
  },
};
