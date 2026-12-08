import React, { useState, useMemo } from 'react';
import { createPortal } from 'react-dom';
import { 
  Plus, 
  Edit3, 
  Trash2, 
  X, 
  Layers, 
  CheckCircle2, 
  FolderPlus,
  Tag,
  Search,
  ArrowUp,
  ArrowDown,
  GripVertical
} from 'lucide-react';
import { Product, ProductList, doesProductBelongToList } from '../types';

interface ProductListsManagerProps {
  lists: ProductList[];
  products: Product[];
  allCategories?: string[];
  onAddList: (list: ProductList) => void;
  onUpdateList: (list: ProductList) => void;
  onDeleteList: (listId: string) => void;
  onReorderLists?: (reorderedLists: ProductList[]) => void;
  onAddCategories?: (cats: string[]) => void;
  onDeleteCategory?: (cat: string) => void;
  onRenameCategory?: (oldCat: string, newCat: string) => void;
}

const parseCategoriesInput = (raw: string): string[] => {
  return raw
    .split(/[,،\n|]+/)
    .map((s) => s.trim())
    .filter((s) => s.length > 0);
};

export const ProductListsManager: React.FC<ProductListsManagerProps> = ({
  lists,
  products,
  allCategories: externalCategories = [],
  onAddList,
  onUpdateList,
  onDeleteList,
  onReorderLists,
  onAddCategories,
  onDeleteCategory,
  onRenameCategory
}) => {
  const [localCategories, setLocalCategories] = useState<string[]>([]);
  const [bulkCategoryInput, setBulkCategoryInput] = useState('');
  const [categorySearchQuery, setCategorySearchQuery] = useState('');

  const [isCreating, setIsCreating] = useState(false);
  const [newListName, setNewListName] = useState('');
  const [newListDesc, setNewListDesc] = useState('');
  const [selectedCategories, setSelectedCategories] = useState<string[]>([]);
  const [selectedNewProductIds, setSelectedNewProductIds] = useState<string[]>([]);
  const [newCatInput, setNewCatInput] = useState('');
  const [newListProductSearch, setNewListProductSearch] = useState('');

  const [editingList, setEditingList] = useState<ProductList | null>(null);
  const [editName, setEditName] = useState('');
  const [editDesc, setEditDesc] = useState('');
  const [editCategories, setEditCategories] = useState<string[]>([]);
  const [editProductIds, setEditProductIds] = useState<string[]>([]);
  const [editNewCatInput, setEditNewCatInput] = useState('');
  const [editListProductSearch, setEditListProductSearch] = useState('');

  const [editingCategory, setEditingCategory] = useState<string | null>(null);
  const [editCategoryNameInput, setEditCategoryNameInput] = useState('');
  const [editCategoryListIds, setEditCategoryListIds] = useState<string[]>([]);

  const [quickCatListId, setQuickCatListId] = useState<string | null>(null);
  const [quickCatInput, setQuickCatInput] = useState('');

  const [linkingCatName, setLinkingCatName] = useState<string | null>(null);
  const [listToDelete, setListToDelete] = useState<ProductList | null>(null);
  const [successMessage, setSuccessMessage] = useState<string | null>(null);

  const [draggedListIndex, setDraggedListIndex] = useState<number | null>(null);
  const [dragOverListIndex, setDragOverListIndex] = useState<number | null>(null);

  const showSuccess = (msg: string) => {
    setSuccessMessage(msg);
    setTimeout(() => setSuccessMessage(null), 2500);
  };

  const moveListToIndex = (fromIndex: number, toIndex: number) => {
    if (
      fromIndex === toIndex ||
      fromIndex < 0 ||
      toIndex < 0 ||
      fromIndex >= lists.length ||
      toIndex >= lists.length
    ) {
      return;
    }
    const next = [...lists];
    const [moved] = next.splice(fromIndex, 1);
    next.splice(toIndex, 0, moved);
    const withOrder = next.map((item, idx) => ({ ...item, sortOrder: idx }));
    if (onReorderLists) {
      onReorderLists(withOrder);
    } else {
      withOrder.forEach((item) => onUpdateList(item));
    }
    showSuccess(`تم نقل قائمة "${moved.name}" إلى الترتيب رقم ${toIndex + 1} بنجاح!`);
  };

  const allCombinedCategories = useMemo(() => {
    const set = new Set<string>();
    externalCategories.forEach((c) => { if (c && c.trim()) set.add(c.trim()); });
    localCategories.forEach((c) => { if (c && c.trim()) set.add(c.trim()); });
    products.forEach((p) => {
      if (p.categoryLabel && p.categoryLabel.trim()) set.add(p.categoryLabel.trim());
    });
    lists.forEach((l) => {
      (l.categories || []).forEach((c) => {
        if (c && c.trim()) set.add(c.trim());
      });
    });
    return Array.from(set);
  }, [externalCategories, localCategories, products, lists]);

  const filteredMasterCategories = useMemo(() => {
    if (!categorySearchQuery.trim()) return allCombinedCategories;
    const q = categorySearchQuery.toLowerCase().trim();
    return allCombinedCategories.filter((c) => c.toLowerCase().includes(q));
  }, [allCombinedCategories, categorySearchQuery]);

  const getCategoryProductCount = (catName: string) => {
    const normalized = catName.trim().toLowerCase();
    return products.filter((p) => {
      const pLabel = (p.categoryLabel || '').trim().toLowerCase();
      const pCat = (p.category || '').trim().toLowerCase();
      return pLabel === normalized || pCat === normalized;
    }).length;
  };

  const getListsWithCategory = (catName: string) => {
    const normalized = catName.trim().toLowerCase();
    return lists.filter((l) =>
      (l.categories || []).some((c) => c.trim().toLowerCase() === normalized)
    );
  };

  const getProductsInList = (list: ProductList) => {
    return products.filter((p) => doesProductBelongToList(p, list, lists));
  };

  const handleAddBulkCategories = (e?: React.FormEvent) => {
    e?.preventDefault();
    const parsed = parseCategoriesInput(bulkCategoryInput);
    if (parsed.length === 0) return;

    if (onAddCategories) {
      onAddCategories(parsed);
    } else {
      setLocalCategories((prev) => Array.from(new Set([...prev, ...parsed])));
    }

    showSuccess(`تمت إضافة (${parsed.length}) أقسام جديدة بنجاح وبدون أي قيود!`);
    setBulkCategoryInput('');
  };

  const handleDeleteCategory = (cat: string) => {
    if (onDeleteCategory) {
      onDeleteCategory(cat);
    } else {
      setLocalCategories((prev) => prev.filter((c) => c !== cat));
      lists.forEach((l) => {
        if (l.categories?.includes(cat)) {
          onUpdateList({
            ...l,
            categories: l.categories.filter((c) => c !== cat)
          });
        }
      });
    }
    showSuccess(`تم حذف قسم "${cat}"`);
  };

  const handleToggleCategoryInList = (list: ProductList, catName: string) => {
    const currentCats = list.categories || [];
    const isIncluded = currentCats.includes(catName);
    const updatedCats = isIncluded
      ? currentCats.filter((c) => c !== catName)
      : [...currentCats, catName];

    onUpdateList({
      ...list,
      categories: updatedCats
    });
    showSuccess(
      isIncluded
        ? `تم فصل قسم "${catName}" عن قائمة "${list.name}"`
        : `تم ربط قسم "${catName}" بقائمة "${list.name}" بنجاح!`
    );
  };

  const handleCreateList = (e: React.FormEvent) => {
    e.preventDefault();
    if (!newListName.trim()) return;

    const extraCats = parseCategoriesInput(newCatInput);
    const finalCategories = Array.from(new Set([...selectedCategories, ...extraCats]));

    const newList: ProductList = {
      id: `list-${Date.now()}`,
      name: newListName.trim(),
      description: newListDesc.trim() || undefined,
      categories: finalCategories,
      productIds: selectedNewProductIds,
      createdAt: new Date().toISOString()
    };

    onAddList(newList);
    if (extraCats.length > 0 && onAddCategories) {
      onAddCategories(extraCats);
    }

    showSuccess(`تم إنشاء قائمة "${newList.name}" بنجاح وتضم (${finalCategories.length}) أقسام!`);
    setNewListName('');
    setNewListDesc('');
    setSelectedCategories([]);
    setSelectedNewProductIds([]);
    setNewListProductSearch('');
    setNewCatInput('');
    setIsCreating(false);
  };

  const handleAddBulkToCreation = () => {
    const parsed = parseCategoriesInput(newCatInput);
    if (parsed.length === 0) return;
    setSelectedCategories((prev) => Array.from(new Set([...prev, ...parsed])));
    if (onAddCategories) {
      onAddCategories(parsed);
    }
    setNewCatInput('');
  };

  const toggleCategoryInCreation = (cat: string) => {
    setSelectedCategories((prev) =>
      prev.includes(cat) ? prev.filter((c) => c !== cat) : [...prev, cat]
    );
  };

  const toggleProductInCreation = (prodId: string) => {
    setSelectedNewProductIds((prev) =>
      prev.includes(prodId) ? prev.filter((id) => id !== prodId) : [...prev, prodId]
    );
  };

  const handleStartEdit = (list: ProductList) => {
    setEditingList(list);
    setEditName(list.name);
    setEditDesc(list.description || '');
    setEditCategories(list.categories || []);
    setEditProductIds(list.productIds || []);
    setEditNewCatInput('');
    setEditListProductSearch('');
  };

  const handleSaveEdit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!editingList || !editName.trim()) return;

    const extraCats = parseCategoriesInput(editNewCatInput);
    const finalCategories = Array.from(new Set([...editCategories, ...extraCats]));

    onUpdateList({
      ...editingList,
      name: editName.trim(),
      description: editDesc.trim() || undefined,
      categories: finalCategories,
      productIds: editProductIds
    });

    if (extraCats.length > 0 && onAddCategories) {
      onAddCategories(extraCats);
    }

    showSuccess(`تم حفظ تعديل قائمة "${editName.trim()}"`);
    setEditingList(null);
  };

  const handleAddBulkToEdit = () => {
    const parsed = parseCategoriesInput(editNewCatInput);
    if (parsed.length === 0) return;
    setEditCategories((prev) => Array.from(new Set([...prev, ...parsed])));
    if (onAddCategories) {
      onAddCategories(parsed);
    }
    setEditNewCatInput('');
  };

  const toggleCategoryInEdit = (cat: string) => {
    setEditCategories((prev) =>
      prev.includes(cat) ? prev.filter((c) => c !== cat) : [...prev, cat]
    );
  };

  const toggleProductInEdit = (prodId: string) => {
    setEditProductIds((prev) =>
      prev.includes(prodId) ? prev.filter((id) => id !== prodId) : [...prev, prodId]
    );
  };

  const handleStartEditCategory = (catName: string) => {
    setLinkingCatName(null);
    setEditingCategory(catName);
    setEditCategoryNameInput(catName);
    const linkedIds = getListsWithCategory(catName).map((l) => l.id);
    setEditCategoryListIds(linkedIds);
  };

  const handleSaveEditCategory = (e: React.FormEvent) => {
    e.preventDefault();
    if (!editingCategory) return;
    const oldName = editingCategory.trim();
    const newName = editCategoryNameInput.trim();
    if (!newName) return;

    const oldNorm = oldName.toLowerCase();

    // Update linked lists membership (using final newName directly when linking)
    lists.forEach((list) => {
      const currentCats = list.categories || [];
      const hadCat = currentCats.some((c) => c.trim().toLowerCase() === oldNorm);
      const shouldHaveCat = editCategoryListIds.includes(list.id);

      if (shouldHaveCat && !hadCat) {
        onUpdateList({
          ...list,
          categories: Array.from(new Set([...currentCats, newName]))
        });
      } else if (!shouldHaveCat && hadCat) {
        onUpdateList({
          ...list,
          categories: currentCats.filter((c) => c.trim().toLowerCase() !== oldNorm)
        });
      }
    });

    if (newName !== oldName) {
      if (onRenameCategory) {
        onRenameCategory(oldName, newName);
      } else {
        setLocalCategories((prev) =>
          Array.from(new Set(prev.map((c) => (c.trim().toLowerCase() === oldNorm ? newName : c))))
        );
      }
      showSuccess(`تم تعديل قسم "${oldName}" إلى "${newName}" بنجاح!`);
    } else {
      showSuccess(`تم تحديث قوائم قسم "${oldName}" بنجاح!`);
    }

    setEditingCategory(null);
  };

  const handleRemoveCategoryFromList = (list: ProductList, categoryToRemove: string) => {
    const updatedCats = (list.categories || []).filter((c) => c !== categoryToRemove);
    onUpdateList({
      ...list,
      categories: updatedCats
    });
    showSuccess(`تم حذف قسم "${categoryToRemove}" من قائمة "${list.name}"`);
  };

  const handleQuickAddCategory = (list: ProductList) => {
    const parsed = parseCategoriesInput(quickCatInput);
    if (parsed.length === 0) return;
    const currentCats = list.categories || [];
    const updatedCats = Array.from(new Set([...currentCats, ...parsed]));

    onUpdateList({
      ...list,
      categories: updatedCats
    });

    if (onAddCategories) {
      onAddCategories(parsed);
    }

    showSuccess(`تمت إضافة (${parsed.length}) أقسام إلى قائمة "${list.name}" بنجاح!`);
    setQuickCatInput('');
    setQuickCatListId(null);
  };

  return (
    <div className="space-y-6 text-right text-neutral-100">
      
      {/* Top Banner explaining the 2-Tier Unlimited Structure */}
      <div className="flex flex-col sm:flex-row items-start sm:items-center justify-between gap-4 bg-[#121218] p-5 sm:p-6 rounded-2xl border border-[#D4AF37]/35 shadow-xs">
        <div>
          <div className="flex items-center gap-2 text-xs font-bold text-[#E8C96D]">
            <Layers className="w-4 h-4 text-[#D4AF37]" />
            <span>نظام الأقسام والقوائم غير المحدودة</span>
          </div>
          <h3 className="text-lg font-bold text-neutral-100 mt-1">
            إدارة الأقسام والقوائم وتوزيعها بكل حرية
          </h3>
          <p className="text-xs text-neutral-400 mt-1 max-w-xl leading-relaxed">
            يمكنك إنشاء **عدد غير محدود من الأقسام** دفعة واحدة (مفصولة بفواصل)، وإنشاء **عدد غير محدود من القوائم** وربطها معاً لتظهر لزبائنك بأعلى درجات الترتيب.
          </p>
        </div>

        <button
          type="button"
          onClick={() => setIsCreating(!isCreating)}
          className="flex items-center gap-2 px-4 py-2.5 text-xs font-bold text-black gold-gradient-bg rounded-xl hover:brightness-110 active:scale-95 transition-all shadow-md shrink-0 cursor-pointer"
        >
          {isCreating ? <X className="w-4 h-4" /> : <Plus className="w-4 h-4 fill-black" />}
          <span>{isCreating ? 'إلغاء' : 'إنشاء قائمة جديدة'}</span>
        </button>
      </div>

      {successMessage && (
        <div className="p-3.5 rounded-xl bg-emerald-950/60 border border-emerald-500/40 text-xs text-emerald-300 font-semibold flex items-center gap-2 shadow-sm animate-fade-in">
          <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0" />
          <span>{successMessage}</span>
        </div>
      )}

      {/* ================= SECTION 1: MASTER UNLIMITED CATEGORIES HUB ================= */}
      <div className="bg-[#121218] border border-[#D4AF37]/35 rounded-2xl p-5 sm:p-6 space-y-4 shadow-sm">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 border-b border-[#D4AF37]/20 pb-3">
          <div>
            <div className="flex items-center gap-2 text-neutral-100 font-bold text-sm">
              <Tag className="w-4 h-4 text-[#D4AF37]" />
              <span>بنك الأقسام والتصنيفات الشامل (غير محدود)</span>
            </div>
            <p className="text-[11px] text-neutral-400 mt-0.5">
              أضف أقسام متجرك هنا (اكتب عدة أقسام مفصولة بفارزة مثل: ساعات، عطور، نظارات، حقائب) وستتاح فوراً في كافة القوائم وإضافة المنتجات.
            </p>
          </div>

          <span className="text-xs font-mono font-bold text-[#E8C96D] bg-[#1C1A13] px-3 py-1 rounded-lg border border-[#D4AF37]/40 shrink-0 self-start sm:self-auto">
            {allCombinedCategories.length} قسم متوفر
          </span>
        </div>

        {/* Bulk Category Addition Form */}
        <form onSubmit={handleAddBulkCategories} className="flex flex-col sm:flex-row gap-2">
          <div className="relative flex-1">
            <input
              type="text"
              placeholder="اكتب أسماء الأقسام مفصولة بفارزة (مثال: ساعات، عطور، حقائب، نظارات، إكسسوارات)..."
              value={bulkCategoryInput}
              onChange={(e) => setBulkCategoryInput(e.target.value)}
              className="w-full px-3.5 py-2.5 bg-[#09090B] border border-[#D4AF37]/30 focus:border-[#D4AF37] rounded-xl text-neutral-100 placeholder-neutral-400 text-xs outline-none"
            />
          </div>
          <button
            type="submit"
            disabled={!bulkCategoryInput.trim()}
            className="px-5 py-2.5 gold-gradient-bg text-black font-bold text-xs rounded-xl transition-all shadow-sm shrink-0 cursor-pointer disabled:opacity-50 flex items-center justify-center gap-1.5"
          >
            <Plus className="w-4 h-4" />
            <span>+ إضافة الأقسام فوراً</span>
          </button>
        </form>

        {/* Search Categories in Pool if many */}
        {allCombinedCategories.length > 6 && (
          <div className="relative pt-1">
            <input
              type="text"
              placeholder="ابحث في الأقسام المضافة..."
              value={categorySearchQuery}
              onChange={(e) => setCategorySearchQuery(e.target.value)}
              className="w-full pr-8 pl-3 py-1.5 bg-[#09090B] border border-[#D4AF37]/30 focus:border-[#D4AF37] rounded-lg text-neutral-100 placeholder-neutral-400 text-xs outline-none"
            />
            <Search className="w-3.5 h-3.5 text-neutral-400 absolute right-2.5 top-3 pointer-events-none" />
          </div>
        )}

        {/* Master Categories Grid / Chips */}
        {allCombinedCategories.length === 0 ? (
          <div className="p-4 bg-[#09090B] rounded-xl text-center text-xs text-neutral-400 border border-[#D4AF37]/20">
            لم تقم بإضافة أقسام بعد. اكتب أول أقسام لمتجرك في الصندوق أعلاه واضغط على "إضافة الأقسام فوراً".
          </div>
        ) : (
          <div className="flex flex-wrap gap-2 pt-1 max-h-56 overflow-y-auto p-1 scrollbar-thin">
            {filteredMasterCategories.map((cat) => {
              const prodCount = getCategoryProductCount(cat);
              const linkedLists = getListsWithCategory(cat);
              const isLinkingThis = linkingCatName === cat;

              return (
                <div
                  key={cat}
                  className="group relative flex items-center gap-2 px-3 py-1.5 bg-[#09090B] hover:bg-[#1C1A13] border border-[#D4AF37]/30 hover:border-[#D4AF37] rounded-xl text-xs font-semibold text-neutral-200 transition-all shadow-xs"
                >
                  <span className="text-[#E8C96D] font-bold">{cat}</span>
                  <span className="text-[10px] text-neutral-400 font-mono">({prodCount} منتج)</span>

                  {linkedLists.length > 0 ? (
                    <span 
                      onClick={() => setLinkingCatName(isLinkingThis ? null : cat)}
                      className="text-[9px] bg-[#121218] text-[#E8C96D] px-1.5 py-0.5 rounded border border-[#D4AF37]/40 cursor-pointer font-bold"
                      title={linkedLists.map((l) => l.name).join('، ')}
                    >
                      {linkedLists.length} قوائم
                    </span>
                  ) : (
                    <button
                      type="button"
                      onClick={() => setLinkingCatName(isLinkingThis ? null : cat)}
                      className="text-[9px] bg-[#121218] hover:bg-[#D4AF37] hover:text-black text-neutral-300 border border-[#D4AF37]/30 px-1.5 py-0.5 rounded transition-colors cursor-pointer"
                      title="ربط هذا القسم بقائمة"
                    >
                      + ربط بقائمة
                    </button>
                  )}

                  <button
                    type="button"
                    onClick={() => handleStartEditCategory(cat)}
                    className="text-neutral-400 hover:text-[#E8C96D] transition-colors p-0.5 cursor-pointer"
                    title={`تعديل اسم وقوائم قسم ${cat}`}
                  >
                    <Edit3 className="w-3.5 h-3.5" />
                  </button>

                  <button
                    type="button"
                    onClick={() => handleDeleteCategory(cat)}
                    className="text-neutral-400 hover:text-red-500 transition-colors p-0.5 cursor-pointer"
                    title={`حذف قسم ${cat}`}
                  >
                    <X className="w-3.5 h-3.5" />
                  </button>

                  {isLinkingThis && (
                    <div className="absolute top-full right-0 mt-1 z-30 w-52 bg-[#121218] border border-[#D4AF37] rounded-xl p-2 shadow-xl space-y-1 animate-fade-in text-right">
                      <div className="flex items-center justify-between text-[11px] font-bold text-[#E8C96D] pb-1 border-b border-[#D4AF37]/20">
                        <span>ربط قسم: {cat}</span>
                        <button onClick={() => setLinkingCatName(null)} className="text-neutral-400 hover:text-neutral-100 cursor-pointer">
                          <X className="w-3 h-3" />
                        </button>
                      </div>

                      {lists.length === 0 ? (
                        <p className="text-[10px] text-neutral-400 p-1">لا توجد قوائم منشأة بعد.</p>
                      ) : (
                        <div className="max-h-36 overflow-y-auto space-y-1">
                          {lists.map((list) => {
                            const isLinked = (list.categories || []).includes(cat);
                            return (
                              <button
                                key={list.id}
                                type="button"
                                onClick={() => handleToggleCategoryInList(list, cat)}
                                className={`w-full text-right px-2 py-1 rounded text-[11px] font-semibold flex items-center justify-between transition-colors cursor-pointer ${
                                  isLinked
                                    ? 'bg-[#1C1A13] text-[#E8C96D]'
                                    : 'hover:bg-[#09090B] text-neutral-300'
                                }`}
                              >
                                <span className="truncate">{list.name}</span>
                                <span>{isLinked ? '✓' : '+'}</span>
                              </button>
                            );
                          })}
                        </div>
                      )}
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        )}
      </div>

      {/* ================= CREATE NEW LIST FORM ================= */}
      {isCreating && (
        <div className="bg-[#121218] border-2 border-[#D4AF37]/60 rounded-2xl p-5 sm:p-7 space-y-5 animate-fade-in shadow-md">
          <div className="border-b border-[#D4AF37]/20 pb-3">
            <h4 className="text-base font-bold text-neutral-100 flex items-center gap-2">
              <FolderPlus className="w-4 h-4 text-[#D4AF37]" />
              <span>إنشاء قائمة جديدة وربط الأقسام بها (غير محدود)</span>
            </h4>
            <span className="text-xs text-neutral-400">
              حدد اسم القائمة واختر الأقسام التي تتبع لها أو اكتب أقساماً جديدة لإضافتها فوراً.
            </span>
          </div>

          <form onSubmit={handleCreateList} className="space-y-4 text-xs">
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div>
                <label className="block text-neutral-300 font-semibold mb-1.5">
                  اسم القائمة (مثال: عطور وساعات، هدايا فاخرة) <span className="text-[#D4AF37]">*</span>
                </label>
                <input
                  type="text"
                  required
                  placeholder="اكتب اسم القائمة..."
                  value={newListName}
                  onChange={(e) => setNewListName(e.target.value)}
                  className="w-full px-3.5 py-2.5 bg-[#09090B] border border-[#D4AF37]/30 focus:border-[#D4AF37] rounded-lg text-neutral-100 placeholder-neutral-400 outline-none"
                />
              </div>

              <div>
                <label className="block text-neutral-300 font-semibold mb-1.5">
                  وصف مختصر للقائمة (اختياري)
                </label>
                <input
                  type="text"
                  placeholder="مثال: تشكيلة فاخرة مختارة بعناية..."
                  value={newListDesc}
                  onChange={(e) => setNewListDesc(e.target.value)}
                  className="w-full px-3.5 py-2.5 bg-[#09090B] border border-[#D4AF37]/30 focus:border-[#D4AF37] rounded-lg text-neutral-100 placeholder-neutral-400 outline-none"
                />
              </div>
            </div>

            <div className="bg-[#09090B] p-4 rounded-xl border border-[#D4AF37]/30 space-y-3">
              <div className="flex items-center justify-between">
                <span className="text-neutral-100 font-bold flex items-center gap-1.5">
                  <Tag className="w-3.5 h-3.5 text-[#D4AF37]" />
                  <span>الأقسام المندرجة تحت هذه القائمة ({selectedCategories.length} محددة):</span>
                </span>
                <span className="text-[11px] text-neutral-400">
                  انقر على القسم لإضافته للقائمة
                </span>
              </div>

              {allCombinedCategories.length > 0 ? (
                <div className="flex flex-wrap gap-2 pt-1 max-h-48 overflow-y-auto">
                  {allCombinedCategories.map((cat) => {
                    const isSelected = selectedCategories.includes(cat);
                    const prodCount = getCategoryProductCount(cat);
                    return (
                      <button
                        type="button"
                        key={cat}
                        onClick={() => toggleCategoryInCreation(cat)}
                        className={`px-3 py-1.5 rounded-xl text-xs font-semibold border transition-all flex items-center gap-1.5 cursor-pointer ${
                          isSelected
                            ? 'bg-[#1C1A13] text-[#E8C96D] border-[#D4AF37] shadow-xs'
                            : 'bg-[#121218] text-neutral-300 border-[#D4AF37]/25 hover:text-neutral-100 hover:border-[#D4AF37]/60'
                        }`}
                      >
                        <span className={`w-3.5 h-3.5 rounded flex items-center justify-center text-[10px] ${
                          isSelected ? 'bg-[#D4AF37] text-black font-bold' : 'border border-neutral-400'
                        }`}>
                          {isSelected ? '✓' : '+'}
                        </span>
                        <span>{cat}</span>
                        <span className="text-[10px] opacity-75 font-mono">({prodCount})</span>
                      </button>
                    );
                  })}
                </div>
              ) : (
                <p className="text-[11px] text-neutral-400 py-1">
                  لا توجد أقسام سابقة. اكتب أسماء الأقسام بالأسفل لإضافتها لهذه القائمة فوراً:
                </p>
              )}

              <div className="pt-2 border-t border-[#D4AF37]/20 flex gap-2">
                <input
                  type="text"
                  placeholder="كتابة أقسام جديدة (يمكنك كتابة عدة أقسام مفصولة بفارزة)..."
                  value={newCatInput}
                  onChange={(e) => setNewCatInput(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter') {
                      e.preventDefault();
                      handleAddBulkToCreation();
                    }
                  }}
                  className="flex-1 px-3 py-2 bg-[#121218] border border-[#D4AF37]/30 focus:border-[#D4AF37] rounded-lg text-neutral-100 placeholder-neutral-400 text-xs outline-none"
                />
                <button
                  type="button"
                  onClick={handleAddBulkToCreation}
                  disabled={!newCatInput.trim()}
                  className="px-4 py-2 bg-[#1C1A13] hover:bg-[#242430] text-[#E8C96D] text-xs font-bold rounded-lg border border-[#D4AF37]/50 transition-colors disabled:opacity-50 cursor-pointer flex items-center gap-1"
                >
                  <Plus className="w-3.5 h-3.5" />
                  <span>إضافة</span>
                </button>
              </div>
            </div>

            {products.length > 0 && (
              <div className="bg-[#09090B] p-4 rounded-xl border border-[#D4AF37]/30 space-y-2.5">
                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                  <span className="text-neutral-100 font-bold">
                    منتجات مضافة مباشرة للقائمة ({selectedNewProductIds.length} محدد):
                  </span>
                  <input
                    type="text"
                    placeholder="ابحث عن منتج..."
                    value={newListProductSearch}
                    onChange={(e) => setNewListProductSearch(e.target.value)}
                    className="px-2.5 py-1 bg-[#121218] border border-[#D4AF37]/25 rounded-lg text-neutral-100 placeholder-neutral-400 text-[11px] outline-none sm:w-48"
                  />
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-1.5 max-h-40 overflow-y-auto scrollbar-thin">
                  {products
                    .filter((p) =>
                      !newListProductSearch.trim() ||
                      p.name.toLowerCase().includes(newListProductSearch.toLowerCase().trim())
                    )
                    .map((p) => {
                      const isPicked = selectedNewProductIds.includes(p.id);
                      return (
                        <button
                          type="button"
                          key={p.id}
                          onClick={() => toggleProductInCreation(p.id)}
                          className={`flex items-center gap-2 p-1.5 rounded-lg border text-right text-[11px] transition-colors cursor-pointer ${
                            isPicked
                              ? 'bg-[#1C1A13] border-[#D4AF37] text-[#E8C96D] font-bold'
                              : 'bg-[#121218] border-[#D4AF37]/20 text-neutral-300 hover:border-[#D4AF37]/50'
                          }`}
                        >
                          <img src={p.image} alt={p.name} referrerPolicy="no-referrer" className="w-7 h-7 rounded object-contain bg-[#09090B] shrink-0" />
                          <span className="truncate flex-1">{p.name}</span>
                          <span className="px-1">{isPicked ? '✓' : '+'}</span>
                        </button>
                      );
                    })}
                </div>
              </div>
            )}

            <div className="flex justify-end gap-2.5 pt-2">
              <button
                type="button"
                onClick={() => setIsCreating(false)}
                className="px-4 py-2.5 rounded-xl text-neutral-400 hover:text-neutral-100 cursor-pointer"
              >
                إلغاء
              </button>

              <button
                type="submit"
                className="px-6 py-2.5 font-bold text-black gold-gradient-bg rounded-xl hover:brightness-110 shadow-md cursor-pointer"
              >
                إنشاء وحفظ القائمة
              </button>
            </div>
          </form>
        </div>
      )}

      {/* ================= LISTS DISPLAY ================= */}
      {lists.length === 0 ? (
        <div className="py-16 text-center space-y-3 bg-[#121218] rounded-2xl border border-[#D4AF37]/30 shadow-xs">
          <div className="w-12 h-12 rounded-full bg-[#1C1A13] border border-[#D4AF37]/40 flex items-center justify-center mx-auto text-[#D4AF37]">
            <Layers className="w-6 h-6" />
          </div>
          <h4 className="text-base font-bold text-neutral-100">لا توجد قوائم مخصصة حالياً</h4>
          <p className="text-xs text-neutral-400 max-w-sm mx-auto leading-relaxed">
            انقر على زر "إنشاء قائمة جديدة" لإنشاء قائمتك الأولى وربط الأقسام بها لتبدو واجهة المتجر مرتبة واحترافية.
          </p>
        </div>
      ) : (
        <div className="space-y-3">
          {lists.length > 1 && (
            <div className="flex flex-wrap items-center justify-between gap-2 px-3.5 py-2.5 bg-[#121218] border border-[#D4AF37]/30 rounded-xl text-[11px] text-neutral-300">
              <span>
                يمكنك ترتيب تسلسل القوائم كما تظهر للزبائن باستخدام الأسهم أو اختيار رقم التسلسل أو السحب:
              </span>
              <span className="text-[#E8C96D] font-bold">الإجمالي: {lists.length} قوائم</span>
            </div>
          )}

          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            {lists.map((list, listIndex) => {
              const listCats = list.categories || [];
              const listProducts = getProductsInList(list);
              const isAddingQuickCat = quickCatListId === list.id;
              const isDragging = draggedListIndex === listIndex;
              const isDragOver = dragOverListIndex === listIndex && draggedListIndex !== listIndex;

              return (
                <div
                  key={list.id}
                  draggable={lists.length > 1}
                  onDragStart={() => setDraggedListIndex(listIndex)}
                  onDragOver={(e) => {
                    e.preventDefault();
                    if (dragOverListIndex !== listIndex) setDragOverListIndex(listIndex);
                  }}
                  onDragLeave={() => {
                    if (dragOverListIndex === listIndex) setDragOverListIndex(null);
                  }}
                  onDrop={(e) => {
                    e.preventDefault();
                    if (draggedListIndex !== null && draggedListIndex !== listIndex) {
                      moveListToIndex(draggedListIndex, listIndex);
                    }
                    setDraggedListIndex(null);
                    setDragOverListIndex(null);
                  }}
                  onDragEnd={() => {
                    setDraggedListIndex(null);
                    setDragOverListIndex(null);
                  }}
                  className={`bg-[#121218] border rounded-2xl p-5 space-y-4 transition-all shadow-xs ${
                    isDragOver
                      ? 'border-[#D4AF37] ring-2 ring-[#D4AF37]/40 scale-[1.01]'
                      : isDragging
                      ? 'border-[#D4AF37]/60 opacity-60'
                      : 'border-[#D4AF37]/35 hover:border-[#D4AF37]'
                  }`}
                >
                  <div className="flex items-start justify-between gap-3 border-b border-[#D4AF37]/20 pb-3">
                    <div className="min-w-0">
                      <div className="flex flex-wrap items-center gap-2">
                        {lists.length > 1 && (
                          <span
                            className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-[#09090B] border border-[#D4AF37]/40 text-[11px] font-mono font-extrabold text-[#D4AF37] cursor-grab active:cursor-grabbing"
                            title="اسحب لإعادة الترتيب"
                          >
                            <GripVertical className="w-3 h-3" />
                            #{listIndex + 1}
                          </span>
                        )}
                        <h4 className="text-base font-bold text-neutral-100">{list.name}</h4>
                        <span className="px-2 py-0.5 rounded-full text-[10px] font-bold bg-[#1C1A13] text-[#E8C96D] border border-[#D4AF37]/40">
                          {listCats.length} أقسام • {listProducts.length} منتجات
                        </span>
                      </div>
                      {list.description && (
                        <p className="text-xs text-neutral-400 mt-1 leading-relaxed">
                          {list.description}
                        </p>
                      )}
                    </div>

                    <div className="flex items-center gap-1 shrink-0">
                      {lists.length > 1 && (
                        <div className="flex items-center gap-1 ml-1 bg-[#09090B] border border-[#D4AF37]/25 rounded-lg p-0.5">
                          <button
                            type="button"
                            disabled={listIndex === 0}
                            onClick={() => moveListToIndex(listIndex, listIndex - 1)}
                            className="p-1 rounded text-neutral-300 hover:text-[#E8C96D] hover:bg-[#1C1A13] disabled:opacity-30 disabled:cursor-not-allowed cursor-pointer transition-colors"
                            title="تقديم القائمة للأمام"
                          >
                            <ArrowUp className="w-3.5 h-3.5" />
                          </button>
                          <select
                            aria-label={`ترتيب قائمة ${list.name}`}
                            value={listIndex}
                            onChange={(e) => moveListToIndex(listIndex, Number(e.target.value))}
                            className="bg-transparent text-[11px] font-mono font-bold text-[#E8C96D] outline-none cursor-pointer px-0.5"
                            title="اختر رقم التسلسل مباشرة"
                          >
                            {lists.map((_, pos) => (
                              <option key={pos} value={pos} className="bg-[#121218] text-neutral-100">
                                {pos + 1}
                              </option>
                            ))}
                          </select>
                          <button
                            type="button"
                            disabled={listIndex === lists.length - 1}
                            onClick={() => moveListToIndex(listIndex, listIndex + 1)}
                            className="p-1 rounded text-neutral-300 hover:text-[#E8C96D] hover:bg-[#1C1A13] disabled:opacity-30 disabled:cursor-not-allowed cursor-pointer transition-colors"
                            title="تأخير القائمة للخلف"
                          >
                            <ArrowDown className="w-3.5 h-3.5" />
                          </button>
                        </div>
                      )}

                      <button
                        type="button"
                        onClick={() => handleStartEdit(list)}
                        className="p-1.5 bg-[#09090B] hover:bg-[#1C1A13] text-neutral-400 hover:text-[#E8C96D] border border-[#D4AF37]/30 rounded-lg transition-colors cursor-pointer"
                        title="تعديل اسم ووصف وأقسام القائمة"
                      >
                        <Edit3 className="w-4 h-4" />
                      </button>

                      <button
                        type="button"
                        onClick={() => setListToDelete(list)}
                        className="p-1.5 bg-[#09090B] hover:bg-red-950/60 text-neutral-400 hover:text-red-600 border border-[#D4AF37]/30 rounded-lg transition-colors cursor-pointer"
                        title="حذف هذه القائمة"
                      >
                        <Trash2 className="w-4 h-4" />
                      </button>
                    </div>
                  </div>

                <div className="space-y-2">
                  <div className="flex items-center justify-between text-xs">
                    <span className="text-neutral-300 font-semibold flex items-center gap-1.5">
                      <Tag className="w-3.5 h-3.5 text-[#D4AF37]" />
                      <span>الأقسام المندرجة بالقائمة:</span>
                    </span>

                    <button
                      type="button"
                      onClick={() => {
                        setQuickCatListId(isAddingQuickCat ? null : list.id);
                        setQuickCatInput('');
                      }}
                      className="text-xs font-bold text-[#E8C96D] hover:underline flex items-center gap-1 cursor-pointer"
                    >
                      <Plus className="w-3.5 h-3.5" />
                      <span>{isAddingQuickCat ? 'إغلاق' : 'إضافة أقسام'}</span>
                    </button>
                  </div>

                  {isAddingQuickCat && (
                    <div className="p-2.5 bg-[#09090B] rounded-xl border border-[#D4AF37]/45 flex gap-2 animate-fade-in">
                      <input
                        type="text"
                        autoFocus
                        placeholder="اكتب أقسام لإضافتها (مفصولة بفارزة مثل: ساعات، عطور)..."
                        value={quickCatInput}
                        onChange={(e) => setQuickCatInput(e.target.value)}
                        onKeyDown={(e) => {
                          if (e.key === 'Enter') {
                            e.preventDefault();
                            handleQuickAddCategory(list);
                          }
                        }}
                        className="flex-1 px-2.5 py-1.5 bg-[#121218] border border-[#D4AF37]/30 rounded-lg text-neutral-100 placeholder-neutral-400 text-xs outline-none"
                      />
                      <button
                        type="button"
                        onClick={() => handleQuickAddCategory(list)}
                        disabled={!quickCatInput.trim()}
                        className="px-3 py-1.5 gold-gradient-bg text-black text-xs font-bold rounded-lg transition-colors disabled:opacity-50 cursor-pointer"
                      >
                        إضافة
                      </button>
                    </div>
                  )}

                  {listCats.length === 0 ? (
                    <div className="p-3 bg-[#09090B] rounded-xl text-center text-neutral-400 text-xs border border-[#D4AF37]/20">
                      لم يتم ربط أي أقسام بهذه القائمة بعد. انقر على "إضافة أقسام" لربط أول قسم.
                    </div>
                  ) : (
                    <div className="flex flex-wrap gap-1.5 pt-1">
                      {listCats.map((cat) => {
                        const count = getCategoryProductCount(cat);
                        return (
                          <div
                            key={cat}
                            className="group flex items-center gap-1.5 px-2.5 py-1 bg-[#1C1A13] border border-[#D4AF37]/35 rounded-lg text-xs font-bold text-[#E8C96D]"
                          >
                            <span>{cat}</span>
                            <span className="text-[10px] text-neutral-400 font-mono">({count})</span>
                            <button
                              type="button"
                              onClick={() => handleRemoveCategoryFromList(list, cat)}
                              className="text-neutral-400 hover:text-red-500 transition-colors p-0.5 cursor-pointer"
                              title={`إزالة قسم ${cat} من هذه القائمة`}
                            >
                              <X className="w-3 h-3" />
                            </button>
                          </div>
                        );
                      })}
                    </div>
                  )}
                </div>

                {listProducts.length > 0 && (
                  <div className="pt-2 border-t border-[#D4AF37]/20 space-y-1.5">
                    <span className="text-[11px] text-neutral-400 block">
                      عينة من المنتجات المعروضة تلقائياً في هذه القائمة:
                    </span>
                    <div className="flex items-center gap-2 overflow-x-auto pb-1 scrollbar-thin">
                      {listProducts.slice(0, 8).map((p) => (
                        <div
                          key={p.id}
                          className="relative w-11 h-11 rounded-lg overflow-hidden border border-[#D4AF37]/30 bg-[#09090B] shrink-0 p-0.5"
                          title={`${p.name} - قسم: ${p.categoryLabel}`}
                        >
                          <img
                            src={p.image}
                            alt={p.name}
                            referrerPolicy="no-referrer"
                            className="w-full h-full object-contain"
                          />
                        </div>
                      ))}
                      {listProducts.length > 8 && (
                        <div className="w-11 h-11 rounded-lg bg-[#1C1A13] border border-[#D4AF37]/40 flex items-center justify-center text-[11px] font-bold text-[#E8C96D] shrink-0 font-mono">
                          +{listProducts.length - 8}
                        </div>
                      )}
                    </div>
                  </div>
                )}

                <div className="pt-2 border-t border-[#D4AF37]/20 flex items-center justify-between text-[11px] text-neutral-400">
                  <span className="flex items-center gap-1 text-emerald-300 font-semibold">
                    <CheckCircle2 className="w-3.5 h-3.5 text-emerald-600" />
                    <span>تظهر في متجر الزبائن مباشرة</span>
                  </span>
                  <button
                    type="button"
                    onClick={() => handleStartEdit(list)}
                    className="px-3 py-1 bg-[#1C1A13] hover:bg-[#242430] text-[#E8C96D] rounded-lg border border-[#D4AF37]/35 font-bold transition-colors cursor-pointer"
                  >
                    تعديل الأقسام ({listCats.length})
                  </button>
                </div>
              </div>
            );
          })}
          </div>
        </div>
      )}

      {/* ================= EDIT LIST MODAL ================= */}
      {editingList && typeof document !== 'undefined' && createPortal(
        <div 
          className="fixed inset-0 z-[200] flex items-center justify-center p-4 bg-black/45 backdrop-blur-xs"
          onClick={() => setEditingList(null)}
        >
          <div 
            className="w-full max-w-lg bg-[#121218] text-neutral-100 border border-[#D4AF37]/50 rounded-2xl p-6 space-y-4 text-right shadow-2xl max-h-[88vh] overflow-y-auto"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex justify-between items-center border-b border-[#D4AF37]/20 pb-3 sticky top-0 bg-[#121218] z-10">
              <h4 className="text-base font-bold text-neutral-100">تعديل اسم وأقسام القائمة</h4>
              <button onClick={() => setEditingList(null)} className="text-neutral-400 hover:text-neutral-100 cursor-pointer">
                <X className="w-5 h-5" />
              </button>
            </div>

            <form onSubmit={handleSaveEdit} className="space-y-4 text-xs">
              <div>
                <label className="block text-neutral-300 font-semibold mb-1.5">اسم القائمة</label>
                <input
                  type="text"
                  required
                  value={editName}
                  onChange={(e) => setEditName(e.target.value)}
                  className="w-full px-3.5 py-2.5 bg-[#09090B] border border-[#D4AF37]/30 focus:border-[#D4AF37] rounded-lg text-neutral-100 outline-none"
                />
              </div>

              <div>
                <label className="block text-neutral-300 font-semibold mb-1.5">الوصف (اختياري)</label>
                <textarea
                  rows={2}
                  value={editDesc}
                  onChange={(e) => setEditDesc(e.target.value)}
                  className="w-full px-3.5 py-2 bg-[#09090B] border border-[#D4AF37]/30 focus:border-[#D4AF37] rounded-lg text-neutral-100 outline-none resize-none"
                />
              </div>

              <div className="bg-[#09090B] p-3.5 rounded-xl border border-[#D4AF37]/30 space-y-2.5">
                <label className="block text-neutral-100 font-bold">
                  الأقسام التابعة لهذه القائمة ({editCategories.length} محددة):
                </label>

                {allCombinedCategories.length > 0 && (
                  <div className="flex flex-wrap gap-1.5 pt-1 max-h-48 overflow-y-auto">
                    {allCombinedCategories.map((cat) => {
                      const isIncluded = editCategories.includes(cat);
                      return (
                        <button
                          type="button"
                          key={cat}
                          onClick={() => toggleCategoryInEdit(cat)}
                          className={`px-2.5 py-1 rounded-lg text-xs font-semibold border transition-all flex items-center gap-1.5 cursor-pointer ${
                            isIncluded
                              ? 'gold-gradient-bg text-black border-[#D4AF37] font-bold'
                              : 'bg-[#121218] text-neutral-300 border-[#D4AF37]/25 hover:text-neutral-100'
                          }`}
                        >
                          <span>{isIncluded ? '✓' : '+'}</span>
                          <span>{cat}</span>
                        </button>
                      );
                    })}
                  </div>
                )}

                <div className="flex gap-2 pt-2 border-t border-[#D4AF37]/20">
                  <input
                    type="text"
                    placeholder="إضافة أقسام جديدة (مفصولة بفارزة)..."
                    value={editNewCatInput}
                    onChange={(e) => setEditNewCatInput(e.target.value)}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter') {
                        e.preventDefault();
                        handleAddBulkToEdit();
                      }
                    }}
                    className="flex-1 px-3 py-1.5 bg-[#121218] border border-[#D4AF37]/30 rounded-lg text-neutral-100 placeholder-neutral-400 text-xs outline-none"
                  />
                  <button
                    type="button"
                    onClick={handleAddBulkToEdit}
                    disabled={!editNewCatInput.trim()}
                    className="px-3 py-1.5 gold-gradient-bg text-black text-xs font-bold rounded-lg border border-[#D4AF37]/40 disabled:opacity-50 cursor-pointer"
                  >
                    + إضافة
                  </button>
                </div>
              </div>

              {products.length > 0 && (
                <div className="bg-[#09090B] p-3.5 rounded-xl border border-[#D4AF37]/30 space-y-2.5">
                  <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                    <label className="block text-neutral-100 font-bold">
                      منتجات محددة داخل هذه القائمة ({editProductIds.length} محدد):
                    </label>
                    <input
                      type="text"
                      placeholder="ابحث عن منتج..."
                      value={editListProductSearch}
                      onChange={(e) => setEditListProductSearch(e.target.value)}
                      className="px-2.5 py-1 bg-[#121218] border border-[#D4AF37]/25 rounded-lg text-neutral-100 placeholder-neutral-400 text-[11px] outline-none sm:w-44"
                    />
                  </div>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-1.5 max-h-40 overflow-y-auto scrollbar-thin">
                    {products
                      .filter((p) =>
                        !editListProductSearch.trim() ||
                        p.name.toLowerCase().includes(editListProductSearch.toLowerCase().trim())
                      )
                      .map((p) => {
                        const isPicked = editProductIds.includes(p.id);
                        return (
                          <button
                            type="button"
                            key={p.id}
                            onClick={() => toggleProductInEdit(p.id)}
                            className={`flex items-center gap-2 p-1.5 rounded-lg border text-right text-[11px] transition-colors cursor-pointer ${
                              isPicked
                                ? 'bg-[#1C1A13] border-[#D4AF37] text-[#E8C96D] font-bold'
                                : 'bg-[#121218] border-[#D4AF37]/20 text-neutral-300 hover:border-[#D4AF37]/50'
                            }`}
                          >
                            <img src={p.image} alt={p.name} referrerPolicy="no-referrer" className="w-7 h-7 rounded object-contain bg-[#09090B] shrink-0" />
                            <span className="truncate flex-1">{p.name}</span>
                            <span className="px-1">{isPicked ? '✓' : '+'}</span>
                          </button>
                        );
                      })}
                  </div>
                </div>
              )}

              <div className="flex justify-end gap-2 pt-2 sticky bottom-0 bg-[#121218]">
                <button
                  type="button"
                  onClick={() => setEditingList(null)}
                  className="px-4 py-2 text-neutral-400 hover:text-neutral-100 cursor-pointer"
                >
                  إلغاء
                </button>
                <button
                  type="submit"
                  className="px-5 py-2 font-bold text-black gold-gradient-bg rounded-lg hover:brightness-110 cursor-pointer"
                >
                  حفظ التعديلات
                </button>
              </div>
            </form>
          </div>
        </div>,
        document.body
      )}

      {/* ================= EDIT CATEGORY MODAL ================= */}
      {editingCategory && typeof document !== 'undefined' && createPortal(
        <div
          className="fixed inset-0 z-[200] flex items-center justify-center p-4 bg-black/55 backdrop-blur-xs"
          onClick={() => setEditingCategory(null)}
        >
          <div
            className="w-full max-w-md bg-[#121218] text-neutral-100 border border-[#D4AF37]/50 rounded-2xl p-6 space-y-4 text-right shadow-2xl max-h-[88vh] overflow-y-auto"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex justify-between items-center border-b border-[#D4AF37]/20 pb-3">
              <h4 className="text-base font-bold text-neutral-100 flex items-center gap-2">
                <Edit3 className="w-4 h-4 text-[#D4AF37]" />
                <span>تعديل القسم</span>
              </h4>
              <button
                type="button"
                onClick={() => setEditingCategory(null)}
                className="text-neutral-400 hover:text-neutral-100 cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <form onSubmit={handleSaveEditCategory} className="space-y-4 text-xs">
              <div>
                <label className="block text-neutral-300 font-semibold mb-1.5">
                  اسم القسم <span className="text-[#D4AF37]">*</span>
                </label>
                <input
                  type="text"
                  required
                  autoFocus
                  value={editCategoryNameInput}
                  onChange={(e) => setEditCategoryNameInput(e.target.value)}
                  className="w-full px-3.5 py-2.5 bg-[#09090B] border border-[#D4AF37]/35 focus:border-[#D4AF37] rounded-lg text-neutral-100 outline-none"
                />
                <p className="text-[11px] text-neutral-400 mt-1">
                  سيتم تحديث اسم القسم تلقائياً في ({getCategoryProductCount(editingCategory)}) منتج وفي كافة القوائم المرتبطة.
                </p>
              </div>

              <div className="bg-[#09090B] p-3.5 rounded-xl border border-[#D4AF37]/30 space-y-2">
                <label className="block text-neutral-100 font-bold">
                  ربط هذا القسم بالقوائم ({editCategoryListIds.length}):
                </label>
                {lists.length === 0 ? (
                  <p className="text-[11px] text-neutral-400">لا توجد قوائم منشأة حالياً.</p>
                ) : (
                  <div className="flex flex-wrap gap-1.5 max-h-40 overflow-y-auto">
                    {lists.map((list) => {
                      const isLinked = editCategoryListIds.includes(list.id);
                      return (
                        <button
                          type="button"
                          key={list.id}
                          onClick={() =>
                            setEditCategoryListIds((prev) =>
                              prev.includes(list.id) ? prev.filter((id) => id !== list.id) : [...prev, list.id]
                            )
                          }
                          className={`px-2.5 py-1 rounded-lg text-xs font-semibold border transition-all flex items-center gap-1.5 cursor-pointer ${
                            isLinked
                              ? 'gold-gradient-bg text-black border-[#D4AF37] font-bold'
                              : 'bg-[#121218] text-neutral-300 border-[#D4AF37]/25 hover:text-neutral-100'
                          }`}
                        >
                          <span>{isLinked ? '✓' : '+'}</span>
                          <span>{list.name}</span>
                        </button>
                      );
                    })}
                  </div>
                )}
              </div>

              <div className="flex justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setEditingCategory(null)}
                  className="px-4 py-2 text-neutral-400 hover:text-neutral-100 cursor-pointer"
                >
                  إلغاء
                </button>
                <button
                  type="submit"
                  className="px-5 py-2 font-bold text-black gold-gradient-bg rounded-lg hover:brightness-110 cursor-pointer"
                >
                  حفظ التعديل
                </button>
              </div>
            </form>
          </div>
        </div>,
        document.body
      )}

      {/* ================= DELETE LIST CONFIRMATION MODAL ================= */}
      {listToDelete && typeof document !== 'undefined' && createPortal(
        <div 
          className="fixed inset-0 z-[200] flex items-center justify-center p-4 bg-black/45 backdrop-blur-xs"
          onClick={() => setListToDelete(null)}
        >
          <div 
            className="w-full max-w-sm bg-[#121218] text-neutral-100 border border-red-300 rounded-2xl p-6 space-y-4 text-right shadow-2xl"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="w-12 h-12 rounded-xl bg-red-950/60 border border-red-500/40 flex items-center justify-center text-red-500 mx-auto">
              <Trash2 className="w-6 h-6" />
            </div>

            <div className="text-center space-y-1">
              <h4 className="text-base font-bold text-neutral-100">تأكيد حذف القائمة</h4>
              <p className="text-xs text-neutral-400">
                هل أنت متأكد من حذف قائمة <strong className="text-[#E8C96D]">"{listToDelete.name}"</strong>؟
              </p>
              <p className="text-[11px] text-neutral-400">
                لن يتم حذف المنتجات أو الأقسام؛ فقط سيتم إزالة تصنيف هذه القائمة من المتجر.
              </p>
            </div>

            <div className="grid grid-cols-2 gap-2.5 pt-2">
              <button
                type="button"
                onClick={() => setListToDelete(null)}
                className="py-2.5 px-4 text-xs font-semibold text-neutral-300 bg-[#09090B] hover:bg-[#1C1C24] border border-[#D4AF37]/25 rounded-xl transition-colors cursor-pointer"
              >
                تراجع وإلغاء
              </button>

              <button
                type="button"
                onClick={() => {
                  onDeleteList(listToDelete.id);
                  showSuccess(`تم حذف قائمة "${listToDelete.name}" بنجاح`);
                  setListToDelete(null);
                }}
                className="py-2.5 px-4 text-xs font-bold text-white bg-red-600 hover:bg-red-700 rounded-xl transition-colors cursor-pointer"
              >
                نعم، احذف القائمة
              </button>
            </div>
          </div>
        </div>,
        document.body
      )}

    </div>
  );
};
