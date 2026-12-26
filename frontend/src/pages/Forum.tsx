import React, { useEffect, useState } from 'react';
import { api } from '../services/api';
import { useAuth } from '../context/AuthContext';
import { useTranslation } from 'react-i18next';
import { MessageSquare, Heart, Share2, Tag, Calendar, Plus, MessageCircle, AlertCircle, HelpCircle } from 'lucide-react';

export const Forum: React.FC = () => {
  const { user } = useAuth();
  const { t } = useTranslation();
  const [posts, setPosts] = useState<any[]>([]);
  const [loading, setLoading] = useState(false);
  const [showCreateModal, setShowCreateModal] = useState(false);

  // New post form state
  const [title, setTitle] = useState('');
  const [content, setContent] = useState('');
  const [tags, setTags] = useState('');
  const [error, setError] = useState('');
  const [creating, setCreating] = useState(false);

  // Active expanded thread for viewing comments
  const [activePost, setActivePost] = useState<any | null>(null);
  const [commentInput, setCommentInput] = useState('');
  const [submittingComment, setSubmittingComment] = useState(false);
  const [editingCommentId, setEditingCommentId] = useState<string | null>(null);
  const [editingCommentText, setEditingCommentText] = useState('');
  const commentsPanelRef = React.useRef<HTMLDivElement>(null);

  const fetchPosts = async () => {
    setLoading(true);
    try {
      const res = await api.get('/forum/list');
      if (res.data && res.data.success) {
        setPosts(res.data.posts);
      }
    } catch (err) {
      console.error('Failed to load forum posts:', err);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    fetchPosts();
  }, []);

  const handleCreatePost = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!title || !content) {
      setError(t('forum.title_content_req', 'Title and content are required.'));
      return;
    }

    setError('');
    setCreating(true);

    const tagsArray = tags.split(',').map(t => t.trim().replace('#', '')).filter(t => t !== '');

    try {
      const res = await api.post('/forum/create', {
        title,
        content,
        tags: tagsArray
      });

      if (res.data && res.data.success) {
        setShowCreateModal(false);
        setTitle('');
        setContent('');
        setTags('');
        fetchPosts();
      }
    } catch (err: any) {
      setError(err.response?.data?.message || 'Failed to submit post.');
    } finally {
      setCreating(false);
    }
  };

  const handleLike = async (postId: string, e: React.MouseEvent) => {
    e.stopPropagation();
    try {
      const res = await api.post(`/forum/like/${postId}`);
      if (res.data && res.data.success) {
        const myId = user?.id || (user as any)?._id?.toString();
        setPosts(prev => prev.map(p => {
          if (p._id === postId) {
            const isLiked = res.data.isLiked;
            const updatedLikes = isLiked 
              ? [...p.likes.filter((uid: any) => (typeof uid === 'object' ? uid?._id?.toString() : uid?.toString()) !== myId), myId] 
              : p.likes.filter((uid: any) => (typeof uid === 'object' ? uid?._id?.toString() : uid?.toString()) !== myId);
            return {
              ...p,
              likes: updatedLikes
            };
          }
          return p;
        }));

        setActivePost((prev: any) => {
          if (prev && prev._id === postId) {
            const isLiked = res.data.isLiked;
            const updatedLikes = isLiked 
              ? [...(prev.likes || []).filter((uid: any) => (typeof uid === 'object' ? uid?._id?.toString() : uid?.toString()) !== myId), myId] 
              : (prev.likes || []).filter((uid: any) => (typeof uid === 'object' ? uid?._id?.toString() : uid?.toString()) !== myId);
            return {
              ...prev,
              likes: updatedLikes
            };
          }
          return prev;
        });
      }
    } catch (err) {
      console.error('Failed to like post:', err);
    }
  };

  const handleExpandPost = async (postId: string) => {
    try {
      const res = await api.get(`/forum/details/${postId}`);
      if (res.data && res.data.success) {
        const post = res.data.post;
        try {
          const commRes = await api.get(`/community/posts/${postId}/comments`);
          if (commRes.data && commRes.data.success) {
            post.comments = commRes.data.comments;
          }
        } catch (commErr) {
          console.error('Failed to load comments sequentially:', commErr);
        }
        setActivePost(post);
        setTimeout(() => {
          commentsPanelRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' });
        }, 100);
      }
    } catch (err) {
      console.error('Failed to fetch thread detail:', err);
    }
  };

  const handleSubmitComment = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!commentInput.trim() || !activePost) return;

    if (commentInput.length > 500) {
      alert('Comment cannot exceed 500 characters.');
      return;
    }

    setSubmittingComment(true);
    try {
      const res = await api.post(`/community/posts/${activePost._id}/comments`, {
        text: commentInput.trim()
      });

      if (res.data && res.data.success) {
        setCommentInput('');
        setActivePost((prev: any) => ({
          ...prev,
          comments: res.data.comments
        }));
        setPosts(prev => prev.map(p => {
          if (p._id === activePost?._id) {
            return {
              ...p,
              comments: res.data.comments
            };
          }
          return p;
        }));
      }
    } catch (err) {
      console.error('Failed to post comment:', err);
    } finally {
      setSubmittingComment(false);
    }
  };

  const handleEditComment = async (commentId: string, newText: string) => {
    if (!newText.trim()) return;
    try {
      const res = await api.put(`/community/comments/${commentId}`, {
        text: newText.trim()
      });

      if (res.data && res.data.success) {
        setEditingCommentId(null);
        setActivePost((prev: any) => ({
          ...prev,
          comments: res.data.comments
        }));
        setPosts(prev => prev.map(p => {
          if (p._id === activePost?._id) {
            return {
              ...p,
              comments: res.data.comments
            };
          }
          return p;
        }));
      }
    } catch (err) {
      console.error('Failed to edit comment:', err);
    }
  };

  const handleDeleteComment = async (commentId: string) => {
    if (!window.confirm(t('common.confirm', 'Are you sure you want to delete this comment?'))) return;

    try {
      const res = await api.delete(`/community/comments/${commentId}`);
      if (res.data && res.data.success) {
        setActivePost((prev: any) => ({
          ...prev,
          comments: res.data.comments
        }));
        setPosts(prev => prev.map(p => {
          if (p._id === activePost?._id) {
            return {
              ...p,
              comments: res.data.comments
            };
          }
          return p;
        }));
      }
    } catch (err) {
      console.error('Failed to delete comment:', err);
    }
  };

  const formatPostDate = (dateStr: string) => {
    return new Date(dateStr).toLocaleDateString('en-IN', {
      day: 'numeric',
      month: 'short',
      year: 'numeric'
    });
  };

  return (
    <div className="space-y-6 pb-12 max-w-3xl mx-auto text-left">
      {/* Banner */}
      <div className="bg-gradient-to-r from-emerald-600 to-green-700 text-white p-5 sm:p-6 rounded-3xl shadow-lg flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h1 className="text-xl sm:text-2xl md:text-3xl font-extrabold tracking-tight">
            {t('forum.title') || 'Community Farmers Forum'}
          </h1>
          <p className="text-emerald-100 text-xs sm:text-sm mt-1 font-medium">
            {t('forum.subtitle') || 'Ask questions, share crop results, discuss weather alerts, and consult certified experts.'}
          </p>
        </div>
        <button
          onClick={() => setShowCreateModal(true)}
          className="px-4 py-2.5 bg-white text-brand-800 hover:bg-brand-50 font-bold rounded-xl text-xs sm:text-sm transition-all duration-150 flex items-center gap-1.5 shrink-0 shadow-sm min-h-[44px]"
        >
          <Plus size={16} /> <span>{t('forum.ask_question') || 'Create Thread'}</span>
        </button>
      </div>

      {/* Posts feed list */}
      <div className="space-y-4">
        {loading ? (
          <div className="flex items-center justify-center py-20 bg-white dark:bg-dark-900 border rounded-3xl">
            <div className="w-8 h-8 border-4 border-t-transparent border-brand-500 rounded-full animate-spin"></div>
          </div>
        ) : posts.length > 0 ? (
          posts.map((item) => {
            const isLiked = item.likes.includes(user?.id);
            return (
              <div
                key={item._id}
                onClick={() => handleExpandPost(item._id)}
                className="bg-white dark:bg-dark-900 border border-gray-100 dark:border-dark-800/40 rounded-3xl p-5 sm:p-6 shadow-sm hover:shadow-md cursor-pointer text-left transition-all duration-150"
              >
                <div className="flex items-center justify-between gap-2">
                  <div className="flex items-center gap-2 min-w-0">
                    <div className="w-9 h-9 bg-brand-100 dark:bg-brand-900/50 rounded-full flex items-center justify-center font-bold text-brand-700 dark:text-brand-400 text-xs uppercase shrink-0">
                      {item.author?.name?.slice(0, 2) || 'TK'}
                    </div>
                    <div className="min-w-0">
                      <h4 className="font-bold text-xs text-gray-800 dark:text-dark-200 truncate">{item.author?.name}</h4>
                      <span className="text-[9px] px-1.5 py-0.5 bg-gray-150 dark:bg-dark-800 text-gray-500 dark:text-dark-400 font-bold rounded uppercase">
                        {item.author?.role || 'Farmer'}
                      </span>
                    </div>
                  </div>
                  <span className="text-[10px] text-gray-400 font-semibold flex items-center gap-0.5 shrink-0">
                    <Calendar size={11} /> {formatPostDate(item.createdAt)}
                  </span>
                </div>

                <h3 className="font-extrabold text-sm sm:text-base text-gray-800 dark:text-dark-50 tracking-tight mt-3 sm:mt-4 line-clamp-2 leading-tight">
                  {item.title}
                </h3>
                <p className="text-xs sm:text-sm text-gray-500 dark:text-dark-400 mt-2 line-clamp-3 leading-relaxed">
                  {item.content}
                </p>

                {/* Tags */}
                {item.tags && item.tags.length > 0 && (
                  <div className="flex flex-wrap gap-1 mt-3 sm:mt-4">
                    {item.tags.map((tag: string, tIdx: number) => (
                      <span key={tIdx} className="px-2 py-0.5 bg-gray-100 dark:bg-dark-800/60 text-gray-600 dark:text-dark-300 font-semibold rounded text-[10px] flex items-center gap-0.5">
                        <Tag size={9} /> #{tag}
                      </span>
                    ))}
                  </div>
                )}

                {/* Actions summary */}
                <div className="border-t border-gray-50 dark:border-dark-850 mt-4 sm:mt-5 pt-3.5 flex items-center gap-6">
                  <button
                    onClick={(e) => handleLike(item._id, e)}
                    className={`flex items-center gap-1.5 text-xs font-bold transition-colors ${
                      isLiked 
                        ? 'text-red-500' 
                        : 'text-gray-500 hover:text-red-500'
                    }`}
                  >
                    <Heart size={15} fill={isLiked ? 'currentColor' : 'none'} />
                    <span>{item.likes?.length || 0}</span>
                  </button>
                  <button
                    type="button"
                    onClick={(e) => {
                      e.stopPropagation();
                      void handleExpandPost(item._id);
                    }}
                    className="flex items-center gap-1.5 text-xs text-gray-500 font-bold hover:text-brand-600 dark:hover:text-brand-400 transition-colors"
                  >
                    <MessageCircle size={15} />
                    <span>{item.comments?.length || 0} {t('forum.comments') || 'Responses'}</span>
                  </button>
                </div>
              </div>
            );
          })
        ) : (
          <div className="bg-white dark:bg-dark-900 rounded-3xl p-8 sm:p-12 text-center border">
            <HelpCircle size={48} className="text-gray-300 dark:text-dark-800 mx-auto mb-3" />
            <p className="font-bold text-sm text-gray-700 dark:text-dark-200">
              {t('forum.no_posts') || 'No community discussions found. Be the first to start a conversation!'}
            </p>
          </div>
        )}
      </div>

      {/* COMMENTS MODAL */}
      {activePost && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-3 sm:p-4 bg-black/60 backdrop-blur-sm animate-fade-in">
          <div 
            ref={commentsPanelRef}
            className="bg-white dark:bg-dark-900 border border-gray-100 dark:border-dark-800 rounded-3xl max-w-lg w-full p-5 sm:p-6 shadow-2xl relative flex flex-col max-h-[85vh] text-left"
          >
            <button
              onClick={() => { setActivePost(null); setEditingCommentId(null); }}
              className="absolute top-4 right-4 text-gray-400 hover:text-gray-700 dark:hover:text-dark-100 font-extrabold text-lg p-2 min-w-[36px] min-h-[36px] flex items-center justify-center"
            >
              ✕
            </button>

            <h2 className="text-lg sm:text-xl font-extrabold text-gray-800 dark:text-dark-50 tracking-tight mb-2 pr-8 truncate">
              {activePost.title}
            </h2>
            <p className="text-[10px] text-gray-400 mb-3">
              Posted by {activePost.author?.name} on {formatPostDate(activePost.createdAt)}
            </p>

            {/* Comments list container */}
            <div className="flex-1 overflow-y-auto pr-1 space-y-3.5 my-3 border-y border-gray-100 dark:border-dark-800/40 py-3.5 min-h-[140px]">
              {activePost.comments && activePost.comments.length > 0 ? (
                activePost.comments.map((comm: any, cIdx: number) => {
                  const commentOwnerId = comm.userId || (comm.author && typeof comm.author === 'object' ? comm.author._id : comm.author);
                  const isOwner = user && commentOwnerId && commentOwnerId.toString() === user.id.toString();
                  const commentText = comm.text || comm.content || '';
                  const commentUsername = comm.username || comm.name || (comm.author && typeof comm.author === 'object' ? comm.author.name : 'User');
                  
                  return (
                    <div key={comm._id || cIdx} className="text-xs bg-gray-50/50 dark:bg-dark-850/20 p-3 sm:p-3.5 rounded-2xl border border-gray-150/40 dark:border-dark-800/30 space-y-2">
                      <div className="flex items-center justify-between">
                        <div className="flex items-center gap-2">
                          <div className="w-6 h-6 bg-brand-100 dark:bg-brand-900/40 rounded-full flex items-center justify-center font-bold text-[9px] text-brand-700 dark:text-brand-400 uppercase">
                            {(commentUsername || 'U').slice(0, 2)}
                          </div>
                          <div>
                            <span className="font-extrabold text-gray-700 dark:text-dark-200 block leading-tight">
                              {commentUsername}
                            </span>
                            <span className="text-[8px] text-gray-400 font-semibold block mt-0.5">
                              {new Date(comm.createdAt).toLocaleString('en-IN', {
                                day: 'numeric',
                                month: 'short',
                                hour: '2-digit',
                                minute: '2-digit'
                              })}
                            </span>
                          </div>
                        </div>

                        {/* Edit/Delete Options */}
                        {isOwner && (
                          <div className="flex items-center gap-2 shrink-0">
                            {editingCommentId === comm._id ? (
                              <button
                                onClick={() => setEditingCommentId(null)}
                                className="text-[9px] font-bold text-gray-400 hover:text-gray-600 transition-colors"
                              >
                                {t('forum.cancel') || 'Cancel'}
                              </button>
                            ) : (
                              <button
                                onClick={() => {
                                  setEditingCommentId(comm._id);
                                  setEditingCommentText(commentText);
                                }}
                                className="text-[9px] font-bold text-brand-600 hover:text-brand-700 transition-colors"
                              >
                                Edit
                              </button>
                            )}
                            <span className="text-gray-300">|</span>
                            <button
                              onClick={() => handleDeleteComment(comm._id)}
                              className="text-[9px] font-bold text-red-500 hover:text-red-600 transition-colors"
                            >
                              Delete
                            </button>
                          </div>
                        )}
                      </div>

                      {editingCommentId === comm._id ? (
                        <div className="flex gap-2 items-center mt-1">
                          <input
                            type="text"
                            value={editingCommentText}
                            onChange={(e) => setEditingCommentText(e.target.value)}
                            className="custom-input py-1 text-xs flex-1"
                            maxLength={500}
                          />
                          <button
                            onClick={() => handleEditComment(comm._id, editingCommentText)}
                            className="px-3 py-1.5 bg-brand-600 text-white rounded-lg font-bold text-[10px] hover:bg-brand-700 transition-colors"
                          >
                            Save
                          </button>
                        </div>
                      ) : (
                        <p className="text-gray-600 dark:text-dark-300 leading-relaxed font-medium pl-1 whitespace-pre-wrap">
                          {commentText}
                        </p>
                      )}
                    </div>
                  );
                })
              ) : (
                <p className="text-center text-xs text-gray-400 py-8">
                  {t('forum.add_comment') || 'No comments yet. Be the first to comment.'}
                </p>
              )}
            </div>

            {/* Submit comment input */}
            {user ? (
              <form onSubmit={handleSubmitComment} className="flex gap-2 mt-2">
                <input
                  type="text"
                  value={commentInput}
                  onChange={(e) => setCommentInput(e.target.value)}
                  placeholder={t('forum.add_comment') || 'Write a response...'}
                  className="custom-input text-xs"
                  disabled={submittingComment}
                  maxLength={500}
                />
                <button
                  type="submit"
                  disabled={submittingComment || !commentInput.trim()}
                  className="px-4 bg-brand-600 hover:bg-brand-700 disabled:bg-gray-150 text-white rounded-xl text-xs font-bold shrink-0 transition-colors min-h-[40px]"
                >
                  {t('forum.reply') || 'Post'}
                </button>
              </form>
            ) : (
              <div className="text-center py-2 mt-2">
                <p className="text-xs text-gray-500 mb-2">You must be logged in to join the discussion.</p>
                <a
                  href="/login"
                  className="inline-block px-4 py-2 bg-brand-600 hover:bg-brand-700 text-white font-bold text-xs rounded-xl shadow-sm transition-colors"
                >
                  Login to Comment
                </a>
              </div>
            )}
          </div>
        </div>
      )}

      {/* CREATE POST MODAL */}
      {showCreateModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-3 sm:p-4 bg-black/60 backdrop-blur-sm">
          <div className="bg-white dark:bg-dark-900 border border-gray-100 dark:border-dark-800 rounded-3xl max-w-md w-full p-5 sm:p-6 shadow-2xl relative animate-fade-in text-left max-h-[85vh] overflow-y-auto">
            <button
              onClick={() => { setShowCreateModal(false); setError(''); }}
              className="absolute top-4 right-4 text-gray-400 hover:text-gray-700 dark:hover:text-dark-100 font-extrabold text-lg p-2 min-w-[36px] min-h-[36px] flex items-center justify-center"
            >
              ✕
            </button>

            <h2 className="text-xl font-extrabold text-gray-800 dark:text-dark-50 tracking-tight mb-4">
              {t('forum.create_post_title') || 'Create Forum Thread'}
            </h2>

            {error && (
              <div className="mb-4 flex items-start gap-2.5 p-3.5 bg-red-50 dark:bg-red-955 border border-red-200/50 rounded-xl text-xs text-red-600">
                <AlertCircle size={16} className="shrink-0 mt-0.5" />
                <span>{error}</span>
              </div>
            )}

            <form onSubmit={handleCreatePost} className="space-y-4">
              <div>
                <label className="block text-xs font-bold text-gray-500 dark:text-dark-400 uppercase mb-1">
                  {t('forum.post_title_label') || 'Thread Title'}
                </label>
                <input
                  type="text"
                  required
                  value={title}
                  onChange={(e) => setTitle(e.target.value)}
                  placeholder={t('forum.post_title_placeholder') || 'e.g. Best organic pesticide for cotton pink bollworm?'}
                  className="custom-input text-xs"
                />
              </div>

              <div>
                <label className="block text-xs font-bold text-gray-500 dark:text-dark-400 uppercase mb-1">
                  {t('forum.post_content_label') || 'Discussion Content'}
                </label>
                <textarea
                  required
                  value={content}
                  onChange={(e) => setContent(e.target.value)}
                  placeholder={t('forum.post_content_placeholder') || 'Describe your farm situation, crop variety, symptoms or observations...'}
                  className="custom-input h-32 resize-none py-2 text-xs"
                />
              </div>

              <div>
                <label className="block text-xs font-bold text-gray-500 dark:text-dark-400 uppercase mb-1">
                  {t('forum.post_tags_label') || 'Category Tags (comma separated)'}
                </label>
                <input
                  type="text"
                  value={tags}
                  onChange={(e) => setTags(e.target.value)}
                  placeholder={t('forum.post_tags_placeholder') || 'cotton, pest, organic, gujarat'}
                  className="custom-input text-xs"
                />
              </div>

              <button
                type="submit"
                disabled={creating}
                className="btn-primary w-full py-3 mt-2 min-h-[44px]"
              >
                {creating ? 'Submitting post...' : (t('forum.post_button') || 'Publish Thread')}
              </button>
            </form>
          </div>
        </div>
      )}
    </div>
  );
};

export default Forum;
