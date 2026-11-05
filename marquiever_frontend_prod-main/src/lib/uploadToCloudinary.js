
export async function uploadToCloudinary(file, uploadDetails) {
  if (!file) {
    throw new Error('Please select a file.');
  }

  if (
    !uploadDetails?.uploadUrl ||
    !uploadDetails?.uploadFields
  ) {
    throw new Error('Invalid upload details received from server.');
  }

  const formData = new FormData();
  formData.append('file', file);

  Object.entries(uploadDetails.uploadFields).forEach(
    ([key, value]) => {
      formData.append(key, String(value));
    }
  );

  const response = await fetch(uploadDetails.uploadUrl, {
    method: 'POST',
    body: formData,
  });

  const result = await response.json().catch(() => ({}));

  if (!response.ok || !result.secure_url) {
    throw new Error(
      result?.error?.message || 'Image upload failed.'
    );
  }

  return {
    publicUrl: result.secure_url,
    publicId: result.public_id,
  };
}
