import { MEDIA_MIME_TYPES } from '@covery/shared';
import { ActionForm } from '@/components/action-form';
import { APPROVAL_LABEL } from '@/lib/format';
import { type MyBanner, getMyBanners, getMyMerchant } from '@/lib/queries/merchant';
import { requireRole } from '@/lib/session';
import { createBanner, deleteBanner, updateBanner, updateMerchant, updateMerchantImages } from '../actions';

const ACCEPT = MEDIA_MIME_TYPES.join(',');

function ImagePreview({ url, alt, small }: { url: string | null; alt: string; small?: boolean }) {
  if (!url) return <p className="muted">Sin imagen.</p>;
  return <img src={url} alt={alt} className={small ? 'media-preview media-preview-sm' : 'media-preview'} />;
}

function BannerFields({ banner }: { banner?: MyBanner }) {
  return (
    <>
      <label>
        {banner ? 'Reemplazar imagen' : 'Imagen'} (JPG, PNG o WebP, máx. 2 MB)
        <input name="image" type="file" accept={ACCEPT} required={!banner} />
      </label>
      <label>
        Título (opcional)
        <input name="title" defaultValue={banner?.title ?? ''} maxLength={120} />
      </label>
      <label>
        Orden
        <input name="sortOrder" type="number" min={0} max={1000} step={1} defaultValue={banner?.sort_order ?? 0} />
      </label>
      <label className="check">
        <input name="isActive" type="checkbox" defaultChecked={banner?.is_active ?? true} />
        Activo (visible en la app)
      </label>
    </>
  );
}

export default async function MerchantSettingsPage() {
  const session = await requireRole(['merchant']);
  const merchant = await getMyMerchant(session.userId);
  if (!merchant) return <p>No encontramos tu comercio.</p>;
  const banners = merchant.status === 'suspended' ? [] : await getMyBanners(merchant.id);

  return (
    <>
      <h1>Mi comercio</h1>
      <div className="card">
        <p>
          Estado: <span className={`badge badge-${merchant.status}`}>{APPROVAL_LABEL[merchant.status]}</span> · Comisión:{' '}
          {merchant.commission_rate}%
        </p>
        <p className="muted">La comisión, la zona y la ubicación solo las modifica un administrador.</p>
      </div>

      {merchant.status === 'suspended' ? (
        <p className="msg msg-error">El comercio está suspendido. Contactá a COVERY.</p>
      ) : (
        <>
          <div className="card">
            <ActionForm action={updateMerchant} submitLabel="Guardar">
              <label>
                Nombre
                <input name="name" defaultValue={merchant.name} required minLength={2} maxLength={120} />
              </label>
              <label>
                Tiempo de preparación (minutos)
                <input name="prepTimeMinutes" type="number" min={1} max={240} defaultValue={merchant.prep_time_minutes} required />
              </label>
              <label>
                Referencia visual para el repartidor
                <input name="visualReference" defaultValue={merchant.visual_reference} required minLength={3} maxLength={300} />
              </label>
              <label className="check">
                <input name="isOpen" type="checkbox" defaultChecked={merchant.is_open} />
                Abierto (recibiendo pedidos)
              </label>
            </ActionForm>
          </div>

          <div className="card">
            <h2>Logo y portada</h2>
            <ActionForm action={updateMerchantImages} submitLabel="Guardar imágenes" variant="secondary">
              <ImagePreview url={merchant.logo_url} alt="Logo actual" small />
              <label>
                Logo (JPG, PNG o WebP, máx. 2 MB)
                <input name="logo" type="file" accept={ACCEPT} />
              </label>
              {merchant.logo_url && (
                <label className="check">
                  <input name="removeLogo" type="checkbox" />
                  Quitar logo
                </label>
              )}

              <ImagePreview url={merchant.banner_url} alt="Portada actual" />
              <label>
                Portada (JPG, PNG o WebP, máx. 2 MB)
                <input name="banner" type="file" accept={ACCEPT} />
              </label>
              {merchant.banner_url && (
                <label className="check">
                  <input name="removeBanner" type="checkbox" />
                  Quitar portada
                </label>
              )}
            </ActionForm>
          </div>

          <h2>Banners promocionales</h2>
          <div className="grid">
            <section className="card">
              <h3>Nuevo banner</h3>
              <ActionForm action={createBanner} submitLabel="Agregar">
                <BannerFields />
              </ActionForm>
            </section>

            {banners.map((b) => (
              <section key={b.id} className="card">
                <ImagePreview url={b.image_url} alt={b.title ?? 'Banner'} />
                <ActionForm action={updateBanner} submitLabel="Guardar" variant="secondary">
                  <input type="hidden" name="bannerId" value={b.id} />
                  <BannerFields banner={b} />
                </ActionForm>
                <ActionForm action={deleteBanner} submitLabel="Eliminar" variant="danger" confirmText="¿Eliminar este banner?">
                  <input type="hidden" name="bannerId" value={b.id} />
                </ActionForm>
              </section>
            ))}
          </div>
        </>
      )}
    </>
  );
}
