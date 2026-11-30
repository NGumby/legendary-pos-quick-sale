// POS needs distinct custom-sale titles before it can attach properties by UUID.
export function nextUniqueCustomSaleTitle(baseTitle, cartLines) {
  const lines = Array.isArray(cartLines) ? cartLines : [];
  const used = new Set(lines.map(line => String(line?.title ?? '').trim()));
  if (!used.has(baseTitle)) return baseTitle;
  let suffix = 2;
  while (used.has(`${baseTitle} (${suffix})`)) suffix++;
  return `${baseTitle} (${suffix})`;
}

export const INITIAL_SUBMISSION = {pending: null, failure: null, savedCount: 0};

export function describeSale({item, properties}) {
  const detail = properties.UPC || properties.Title;
  return `${item.title} $${item.price}${detail ? ` (${detail})` : ''}`;
}

// One native cart write at a time. The UI can edit a separate draft as soon
// as the submitted item's payload has been captured.
export function createQuickSaleSubmission(cart, onChange) {
  let state = INITIAL_SUBMISSION;

  function update(patch) {
    state = {...state, ...patch};
    onChange(state);
  }

  async function submit(payload, keepOpen, startNextItem) {
    if (state.pending || state.failure) return false;
    const sale = {payload, keepOpen};
    update({pending: sale});
    let canRetry = true;
    try {
      if (keepOpen) startNextItem?.();
      if (cart.current.value?.editable === false) throw new Error('Cart is not editable.');
      const title = nextUniqueCustomSaleTitle(payload.item.title, cart.current.value?.lineItems);

      // A missing acknowledgement can leave the line in the cart. Retrying
      // is safe only before the write or after a confirmed rollback.
      canRetry = false;
      const uuid = await cart.addCustomSale({...payload.item, title});
      if (!uuid) throw new Error('Shopify did not return a line item UUID.');
      try {
        await cart.addLineItemProperties(uuid, payload.properties);
      } catch (metadataError) {
        try {
          await cart.removeLineItem(uuid);
        } catch {
          throw new Error('Sale added without UPC/details. Manually remove it from the cart.');
        }
        canRetry = true;
        throw metadataError;
      }
    } catch (error) {
      const message = error?.message || 'Could not add sale.';
      update({pending: null, failure: {...sale, message, canRetry}});
      return false;
    }
    update({pending: null, savedCount: state.savedCount + 1});
    return true;
  }

  function dismissFailure() {
    if (state.failure) update({failure: null});
  }

  async function retryFailure(failure) {
    if (failure !== state.failure || !failure?.canRetry || !failure.keepOpen) return false;
    dismissFailure();
    return submit(failure.payload, true);
  }

  return {submit, dismissFailure, retryFailure, get current() { return state; }};
}
