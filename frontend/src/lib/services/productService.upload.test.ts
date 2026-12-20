import { beforeEach, describe, expect, it, vi } from 'vitest';

const post = vi.fn();
const get = vi.fn();

vi.mock('@/lib/apiClient', () => ({
  default: { post, get },
  // The real rule: no response from the server means the network failed.
  isNetworkError: (error: { response?: unknown }) => !error.response,
}));
vi.mock('@/lib/imageDownscale', () => ({ downscaleImage: async (file: File) => file }));

const { productService } = await import('./productService');

const dropped = Object.assign(new Error('Network Error'), { code: 'ERR_NETWORK' });
const sentId = () => (post.mock.calls.at(-1)?.[1] as FormData).get('clientUploadId');

describe('productService.uploadImage on a dropped connection', () => {
  beforeEach(() => {
    post.mockReset();
    get.mockReset();
  });

  it('returns the image when the upload landed before the connection dropped', async () => {
    post.mockRejectedValue(dropped);
    get.mockImplementation(async () => ({
      data: { success: true, data: { images: [{ _id: 'i1', url: '/u/1.jpg', isPrimary: true, clientUploadId: sentId() }] } },
    }));

    const image = await productService.uploadImage('p1', new File(['x'], 'a.jpg'));

    expect(image._id).toBe('i1');
  });

  it('still fails when the upload did not land', async () => {
    post.mockRejectedValue(dropped);
    get.mockResolvedValue({ data: { success: true, data: { images: [] } } });

    await expect(productService.uploadImage('p1', new File(['x'], 'a.jpg'))).rejects.toBe(dropped);
  });

  it('sends the same id when the same photo is retried', async () => {
    const file = new File(['x'], 'a.jpg');
    post.mockRejectedValue(dropped);
    get.mockResolvedValue({ data: { success: true, data: { images: [] } } });

    await productService.uploadImage('p1', file).catch(() => undefined);
    const first = sentId();
    await productService.uploadImage('p1', file).catch(() => undefined);

    expect(sentId()).toBe(first);
  });
});
