import { ActionForm } from '@/components/action-form';
import { getMyMerchant } from '@/lib/queries/merchant';
import { requireRole } from '@/lib/session';
import { createClient } from '@/lib/supabase/server';
import { createProduct, updateProduct } from '../actions';

interface Product {
  id: string;
  name: string;
  description: string | null;
  price: number;
  is_available: boolean;
}

function ProductFields({ product }: { product?: Product }) {
  return (
    <>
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

  const supabase = await createClient();
  const { data, error } = await supabase
    .from('products')
    .select('id, name, description, price, is_available')
    .eq('merchant_id', merchant.id)
    .order('name');
  if (error) throw error;
  const products = (data ?? []) as Product[];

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
