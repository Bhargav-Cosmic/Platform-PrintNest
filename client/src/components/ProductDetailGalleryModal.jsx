import React, { useState, useEffect } from 'react';
import { X, ShoppingBag, Plus, Minus, Trash2, ChevronLeft, ChevronRight } from 'lucide-react';

export default function ProductDetailGalleryModal({
  product,
  quantity = 0,
  onUpdateQty,
  onClose,
  primaryButtonLabel = 'Add to Bill'
}) {
  const gallery = (() => {
    if (!product) return [];
    const list = Array.isArray(product.images)
      ? product.images.filter((u) => typeof u === 'string' && u.trim())
      : [];
    if (product.image && !list.includes(product.image)) {
      list.unshift(product.image);
    }
    return list;
  })();

  const [activeIndex, setActiveIndex] = useState(0);

  useEffect(() => {
    setActiveIndex(0);
  }, [product?.id]);

  if (!product) return null;

  const activeImage = gallery[activeIndex] || gallery[0] || '';
  const maxStock = Number.isFinite(Number(product.stock)) ? Number(product.stock) : 99;
  const inStock = maxStock > 0 && product.available !== false;
  const discountPct = product.original_price && product.original_price > product.price
    ? Math.round(((product.original_price - product.price) / product.original_price) * 100)
    : 0;

  return (
    <div
      className="fixed inset-0 z-50 bg-slate-900/55 backdrop-blur-xs flex items-center justify-center p-3 sm:p-4"
      role="dialog"
      aria-modal="true"
      aria-label={product.name}
      onClick={onClose}
    >
      <div
        className="bg-white rounded-3xl max-w-lg w-full p-4 sm:p-6 shadow-2xl border border-slate-200 relative max-h-[90vh] overflow-y-auto space-y-4"
        onClick={(e) => e.stopPropagation()}
      >
        <button
          type="button"
          onClick={onClose}
          aria-label="Close product details"
          className="absolute top-3.5 right-3.5 p-1.5 text-slate-400 hover:text-slate-700 rounded-full hover:bg-slate-100 z-10"
        >
          <X className="w-5 h-5" />
        </button>

        {/* Main Preview + Carousel Controls */}
        <div className="space-y-2.5">
          <div className="w-full aspect-square sm:aspect-[4/3] rounded-2xl bg-slate-50 border border-slate-200 overflow-hidden relative flex items-center justify-center">
            {activeImage ? (
              <img
                src={activeImage}
                alt={`${product.name} preview ${activeIndex + 1}`}
                className="w-full h-full object-contain p-2"
              />
            ) : (
              <ShoppingBag className="w-16 h-16 text-slate-300" />
            )}

            {gallery.length > 1 && (
              <>
                <button
                  type="button"
                  aria-label="Previous image"
                  onClick={() => setActiveIndex((prev) => (prev - 1 + gallery.length) % gallery.length)}
                  className="absolute left-2 top-1/2 -translate-y-1/2 w-8 h-8 rounded-full bg-white/90 hover:bg-white border border-slate-200 text-slate-700 flex items-center justify-center shadow-sm"
                >
                  <ChevronLeft className="w-4 h-4" />
                </button>
                <button
                  type="button"
                  aria-label="Next image"
                  onClick={() => setActiveIndex((prev) => (prev + 1) % gallery.length)}
                  className="absolute right-2 top-1/2 -translate-y-1/2 w-8 h-8 rounded-full bg-white/90 hover:bg-white border border-slate-200 text-slate-700 flex items-center justify-center shadow-sm"
                >
                  <ChevronRight className="w-4 h-4" />
                </button>
                <span className="absolute bottom-2 right-2 px-2 py-0.5 rounded-full bg-slate-900/75 text-white text-[10px] font-bold font-mono">
                  {activeIndex + 1} / {gallery.length}
                </span>
              </>
            )}
          </div>

          {/* Clickable Gallery Thumbnails */}
          {gallery.length > 1 && (
            <div className="flex items-center gap-2 overflow-x-auto pb-1 pn-no-scrollbar" data-testid="product-gallery-thumbnails">
              {gallery.map((imgUrl, idx) => (
                <button
                  key={`${imgUrl}-${idx}`}
                  type="button"
                  onClick={() => setActiveIndex(idx)}
                  className={`w-14 h-14 rounded-xl overflow-hidden border-2 shrink-0 bg-white transition ${
                    idx === activeIndex ? 'border-blue-600 ring-2 ring-blue-100' : 'border-slate-200 hover:border-slate-300'
                  }`}
                >
                  <img src={imgUrl} alt={`Thumbnail ${idx + 1}`} className="w-full h-full object-cover" />
                </button>
              ))}
            </div>
          )}
        </div>

        {/* Product Info */}
        <div className="space-y-1.5">
          <div className="flex flex-wrap items-center gap-2">
            {product.category && (
              <span className="text-[10px] font-bold text-blue-700 bg-blue-50 px-2.5 py-0.5 rounded-full border border-blue-200">
                {product.category}
              </span>
            )}
            {discountPct > 0 && (
              <span className="text-[10px] font-black text-white bg-rose-600 px-2 py-0.5 rounded-full">
                {discountPct}% OFF
              </span>
            )}
            {product.sku && (
              <span className="text-[11px] font-mono text-slate-400">#{product.sku}</span>
            )}
          </div>

          <h3 className="text-base sm:text-lg font-black text-slate-900 leading-snug">{product.name}</h3>

          <div className="flex items-baseline gap-2 pt-0.5">
            <span className="text-xl font-black text-slate-900 font-mono">₹{Number(product.price || 0)}</span>
            {product.original_price && product.original_price > product.price && (
              <span className="text-xs text-slate-400 line-through font-mono">₹{product.original_price}</span>
            )}
            <span className={`ml-auto text-xs font-bold ${inStock ? 'text-emerald-600' : 'text-rose-600'}`}>
              {inStock ? `${maxStock} available` : 'Out of Stock'}
            </span>
          </div>
        </div>

        {product.description && (
          <div className="p-3 rounded-2xl bg-slate-50 border border-slate-200 text-xs text-slate-600 leading-relaxed">
            {product.description}
          </div>
        )}

        {/* Bill / Cart Action Controls */}
        <div className="pt-1 flex items-center gap-3">
          {!inStock ? (
            <button
              type="button"
              disabled
              className="w-full py-3 rounded-2xl bg-slate-200 text-slate-500 text-xs font-bold cursor-not-allowed"
            >
              Currently Out of Stock
            </button>
          ) : quantity > 0 ? (
            <div className="w-full flex items-center justify-between gap-3 p-2 rounded-2xl bg-blue-50 border border-blue-200">
              <div className="flex items-center gap-1.5">
                <button
                  type="button"
                  onClick={() => onUpdateQty(product.id, -1)}
                  className="w-9 h-9 rounded-xl bg-white border border-slate-200 text-slate-700 hover:bg-slate-100 flex items-center justify-center shadow-2xs"
                  aria-label={`Decrease ${product.name}`}
                >
                  {quantity === 1 ? <Trash2 className="w-4 h-4 text-rose-500" /> : <Minus className="w-4 h-4" />}
                </button>
                <span className="w-8 text-center text-sm font-black font-mono text-blue-900">{quantity}</span>
                <button
                  type="button"
                  onClick={() => onUpdateQty(product.id, 1)}
                  disabled={quantity >= maxStock}
                  className="w-9 h-9 rounded-xl bg-blue-600 hover:bg-blue-700 text-white flex items-center justify-center disabled:opacity-40"
                  aria-label={`Increase ${product.name}`}
                >
                  <Plus className="w-4 h-4" />
                </button>
              </div>
              <button
                type="button"
                onClick={onClose}
                className="px-4 py-2.5 rounded-xl bg-blue-600 hover:bg-blue-700 text-white text-xs font-extrabold"
              >
                Done · ₹{Number(product.price || 0) * quantity}
              </button>
            </div>
          ) : (
            <button
              type="button"
              onClick={() => onUpdateQty(product.id, 1)}
              className="w-full py-3 rounded-2xl bg-blue-600 hover:bg-blue-700 text-white text-xs font-extrabold inline-flex items-center justify-center gap-2 shadow-sm transition"
            >
              <Plus className="w-4 h-4" />
              <span>{primaryButtonLabel} · ₹{Number(product.price || 0)}</span>
            </button>
          )}
        </div>
      </div>
    </div>
  );
}
