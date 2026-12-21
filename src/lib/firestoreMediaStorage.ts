import {
  Firestore,
  doc,
  setDoc,
  getDoc,
  getDocs,
  collection,
  deleteDoc
} from 'firebase/firestore';

export interface MediaStorageMetadata {
  id: string;
  mimeType: string;
  totalChunks: number;
  totalSize: number;
  createdAt: string;
  postId?: string;
  campaignId?: string;
  productId?: string;
  fileName?: string;
  [key: string]: any;
}

// 500 KB per chunk (in Base64 this is ~680 KB, well within Firestore 1MB document limit)
const CHUNK_SIZE_BYTES = 500 * 1024;

/**
 * Splits a Buffer or Uint8Array into chunks and stores them permanently in Firestore.
 */
export async function saveMediaToFirestore(
  db: Firestore,
  mediaId: string,
  mediaData: Buffer | Uint8Array,
  mimeType: string = 'video/mp4',
  extraMeta: Record<string, any> = {}
): Promise<MediaStorageMetadata> {
  const cleanId = mediaId.replace(/[^a-zA-Z0-9_\-]/g, '-');
  const buffer = Buffer.isBuffer(mediaData) ? mediaData : Buffer.from(mediaData);
  const totalSize = buffer.length;
  const totalChunks = Math.ceil(totalSize / CHUNK_SIZE_BYTES);

  console.log(`[FirestoreMediaStorage] Saving media "${cleanId}" (${totalSize} bytes, ${totalChunks} chunks, mime: ${mimeType})...`);

  // 1. Write the metadata document
  const metadata: MediaStorageMetadata = {
    id: cleanId,
    mimeType,
    totalChunks,
    totalSize,
    createdAt: new Date().toISOString(),
    ...extraMeta
  };

  await setDoc(doc(db, 'firestore_media_storage', cleanId), metadata);

  // 2. Write all chunks in parallel batches of 5 to balance throughput and connection stability
  const batchSize = 5;
  for (let i = 0; i < totalChunks; i += batchSize) {
    const chunkPromises = [];
    for (let j = i; j < Math.min(i + batchSize, totalChunks); j++) {
      const start = j * CHUNK_SIZE_BYTES;
      const end = Math.min(start + CHUNK_SIZE_BYTES, totalSize);
      const chunkBuffer = buffer.subarray(start, end);
      const chunkBase64 = chunkBuffer.toString('base64');

      const chunkDocRef = doc(db, 'firestore_media_storage', cleanId, 'chunks', `chunk_${j}`);
      chunkPromises.push(
        setDoc(chunkDocRef, {
          index: j,
          data: chunkBase64,
          size: chunkBuffer.length
        })
      );
    }
    await Promise.all(chunkPromises);
    console.log(`[FirestoreMediaStorage] Saved chunks ${i} to ${Math.min(i + batchSize, totalChunks) - 1} of ${totalChunks}`);
  }

  console.log(`[FirestoreMediaStorage] Media "${cleanId}" permanently saved to Firestore successfully.`);
  return metadata;
}

/**
 * Retrieves a media file from Firestore, reassembles all chunks, and returns the Buffer.
 */
export async function getMediaFromFirestore(
  db: Firestore,
  mediaId: string
): Promise<{ buffer: Buffer; metadata: MediaStorageMetadata } | null> {
  const cleanId = mediaId.replace(/[^a-zA-Z0-9_\-]/g, '-');
  
  // 1. Fetch metadata
  const metaSnap = await getDoc(doc(db, 'firestore_media_storage', cleanId));
  if (!metaSnap.exists()) {
    return null;
  }
  const metadata = metaSnap.data() as MediaStorageMetadata;

  // 2. Fetch all chunk documents
  const chunksSnap = await getDocs(collection(db, 'firestore_media_storage', cleanId, 'chunks'));
  if (chunksSnap.empty) {
    console.warn(`[FirestoreMediaStorage] Metadata exists for "${cleanId}" but no chunks found.`);
    return null;
  }

  const chunkDocs = chunksSnap.docs
    .map(d => d.data())
    .sort((a, b) => a.index - b.index);

  if (chunkDocs.length < metadata.totalChunks) {
    console.warn(`[FirestoreMediaStorage] Expected ${metadata.totalChunks} chunks but only found ${chunkDocs.length}.`);
  }

  // 3. Reassemble binary buffer
  const bufferParts = chunkDocs.map(c => Buffer.from(c.data, 'base64'));
  const fullBuffer = Buffer.concat(bufferParts);

  return {
    buffer: fullBuffer,
    metadata
  };
}

/**
 * Checks if a media item exists in Firestore.
 */
export async function isMediaInFirestore(db: Firestore, mediaId: string): Promise<boolean> {
  const cleanId = mediaId.replace(/[^a-zA-Z0-9_\-]/g, '-');
  const snap = await getDoc(doc(db, 'firestore_media_storage', cleanId));
  return snap.exists();
}

/**
 * Deletes a media file and all its chunks from Firestore.
 */
export async function deleteMediaFromFirestore(db: Firestore, mediaId: string): Promise<void> {
  const cleanId = mediaId.replace(/[^a-zA-Z0-9_\-]/g, '-');
  const chunksSnap = await getDocs(collection(db, 'firestore_media_storage', cleanId, 'chunks'));
  const deletePromises = chunksSnap.docs.map(d => deleteDoc(d.ref));
  await Promise.all(deletePromises);
  await deleteDoc(doc(db, 'firestore_media_storage', cleanId));
  console.log(`[FirestoreMediaStorage] Deleted media "${cleanId}" and all chunks from Firestore.`);
}
