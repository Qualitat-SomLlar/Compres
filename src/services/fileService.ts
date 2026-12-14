import { collection, addDoc, getDocs, query, where, deleteDoc, doc } from 'firebase/firestore';
import { db } from '../lib/firebase';
import { Attachment, AttachmentCategory } from '../types';

/**
 * Mida màxima d'un adjunt: 750 KB (768.000 bytes).
 * El fitxer es desa en Base64 dins d'un document de Firestore, i el Base64 ocupa ~4/3 de l'original:
 * 768.000 bytes -> ~1.024.000 caràcters. El límit d'un document de Firestore és 1 MiB (1.048.576 bytes),
 * de manera que queden ~24 KB de marge per a la resta de camps (nom, categoria, autoria, dates...).
 * Font única del límit: la fan servir tant aquest servei com el component FileUploader.
 */
export const MAX_ATTACHMENT_BYTES = 750 * 1024; // 768.000 bytes
export const MAX_ATTACHMENT_LABEL = '750 KB';

/**
 * Funció auxiliar per convertir un File a Base64 data URL
 */
const fileToBase64 = (file: File): Promise<string> => {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.readAsDataURL(file);
    reader.onload = () => resolve(reader.result as string);
    reader.onerror = (error) => reject(error);
  });
};

/**
 * Servei per gestionar fitxers directament a Cloud Firestore (compatible 100% amb el Pla Spark gratuït).
 * Els documents (PDF, imatges, etc.) es guarden en format DataURL (Base64) a la col·lecció 'attachments'.
 */
export const fileService = {
  /**
   * Puja un fitxer convertint-lo a DataURL i emmagatzemant-lo a Firestore.
   */
  async uploadFile(
    file: File, 
    purchaseRequestId: string, 
    category: AttachmentCategory, 
    userId: string, 
    userName: string
  ): Promise<Attachment> {
    // Límit compartit amb FileUploader (vegeu MAX_ATTACHMENT_BYTES)
    if (file.size > MAX_ATTACHMENT_BYTES) {
      const sizeKB = Math.round(file.size / 1024);
      throw new Error(`El fitxer "${file.name}" és massa pesat (${sizeKB} KB). El límit per document al sistema és de ${MAX_ATTACHMENT_LABEL}. Si us plau, comprimeix el PDF o la imatge.`);
    }

    const base64Data = await fileToBase64(file);
    const storagePath = `firestore://attachments/${purchaseRequestId}/${file.name}`;

    const attachmentData: Omit<Attachment, 'id'> = {
      purchaseRequestId,
      fileName: file.name,
      storagePath,
      downloadURL: base64Data, // DataURL directament descarregable / visualitzable
      mimeType: file.type || 'application/octet-stream',
      size: file.size,
      category,
      uploadedByUserId: userId,
      uploadedByUserName: userName,
      createdAt: new Date().toISOString(),
      status: 'completed'
    };

    // Guardar a la col·lecció 'attachments' de Firestore
    const docRef = await addDoc(collection(db, 'attachments'), attachmentData);
    return {
      id: docRef.id,
      ...attachmentData
    };
  },

  /**
   * Obté tots els adjunts associats a un expedient de compra des de Firestore.
   */
  async getAttachments(purchaseRequestId: string): Promise<Attachment[]> {
    try {
      const q = query(
        collection(db, 'attachments'),
        where('purchaseRequestId', '==', purchaseRequestId)
      );
      const snapshot = await getDocs(q);
      return snapshot.docs.map(doc => ({
        ...doc.data(),
        id: String(doc.id)
      } as Attachment));
    } catch (error) {
      console.error("Error carregant fitxers adjunts des de Firestore:", error);
      return [];
    }
  },

  /**
   * Elimina un fitxer de Firestore.
   */
  async deleteFile(attachmentId: string, _storagePath?: string): Promise<void> {
    try {
      const docRef = doc(db, 'attachments', attachmentId);
      await deleteDoc(docRef);
    } catch (err) {
      console.error("Error eliminant el document:", err);
      throw err;
    }
  }
};

