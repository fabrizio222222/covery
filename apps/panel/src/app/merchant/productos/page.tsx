import { MEDIA_MIME_TYPES } from '@covery/shared';
import { ActionForm } from '@/components/action-form';
import { type MyProduct, getMyMerchant, getMyProducts } from '@/lib/queries/merchant';
import { requireRole } from '@/lib/session';
import { createProduct, updateProduct } from '../actions';

const ACCEPT = MEDIA_MIME_TYPES.join(',');

function ProductFields({ product }: { product?: MyProduct }) {
  return (
    <>
      {product?.image_url && (
        <img src={product.image_url} alt={product.name} className="media-preview media-preview-sm" />
      )}
      <label>
        Nombre
        <input name="name" defaultValue={product?.name} required maxLength={120} />
      </label>
      <label>
        Descripción
        <textarea name="description" defaultValue={product?.description ?? ''} maxLength={1000} rows={2} />
      </label>
      <label>
        Precio ($)
        <input name="price" type="number" min="0" max="10000000" step="0.01" defaultValue={product?.price} required />
      </label>
      <label>
        {product?.image_url ? 'Reemplazar foto' : 'Foto'} (JPG, PNG o WebP, máx. 2 MB)
        <input name="image" type="file" accept={ACCEPT} />
      </label>
      {product?.image_url && (
        <label className="check">
          <input name="removeImage" type="checkbox" />
          Quitar foto
        </label>
      )}
      <label className="check">
        <input name="isAvailable" type="checkbox" defaultChecked={product?.is_available ?? true} />
        Disponible
      </label>
    </>
  );
}

export default async function ProductsPage() {
  const session = await requireRole(['merchant']);
  const merchant = await getMyMerchant(session.userId);
  if (!merchant) return <p>No encontramos tu comercio.</p>;
  const products = await getMyProducts(merchant.id);

  return (
    <>
      <h1>Productos</h1>
      <p className="muted">Los productos no se borran (quedan en pedidos anteriores). Para ocultarlos, desmarcá “Disponible”.</p>

      <div className="grid">
        <section className="card">
          <h2>Nuevo producto</h2>
          <ActionForm action={createProduct} submitLabel="Agregar">
            <ProductFields />
          </ActionForm>
        </section>

        {products.map((p) => (
          <section key={p.id} className="card">
            <ActionForm action={updateProduct} submitLabel="Guardar" variant="secondary">
              <input type="hidden" name="productId" value={p.id} />
              <ProductFields product={p} />
            </ActionForm>
          </section>
        ))}
      </div>
    </>
  );
}
