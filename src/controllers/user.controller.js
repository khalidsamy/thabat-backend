const bcrypt = require('bcrypt');
const User = require('../models/User.model');
const Progress = require('../models/Progress.model');
const { signUserToken } = require('../utils/tokens');
const { deleteAccount: deleteAccountRows } = require('../services/accountDeletion');

/**
 * @desc    Get current user profile
 * @route   GET /api/user/profile
 * @access  Private
 */
exports.getUserProfile = async (req, res, next) => {
  try {
    const user = await User.findById(req.user.userId).select('-passwordHash');
    if (!user) {
      return res.status(404).json({
        success: false,
        message: 'User not found'
      });
    }

    return res.status(200).json({
      success: true,
      user
    });
  } catch (error) {
    return next(error);
  }
};

/**
 * @desc    Update user profile (e.g., target Surah, revision intensity)
 * @route   PATCH /api/user/profile
 * @access  Private
 */
exports.updateProfile = async (req, res, next) => {
  try {
    const { 
      name, 
      currentTargetSurah, 
      reviewPace, 
      setupCompleted, 
      hifzStatus, 
      hifzDirection,
      currentGoal, 
      dailyCapacity, 
      revisionIntensity 
    } = req.body;
    
    // Find and update the user
    const user = await User.findById(req.user.userId);
    
    if (!user) {
      return res.status(404).json({
        success: false,
        message: 'User not found'
      });
    }

    // Update optional fields
    if (name !== undefined) user.name = name.trim();
    if (currentTargetSurah !== undefined) user.currentTargetSurah = currentTargetSurah.trim();
    if (reviewPace !== undefined) user.reviewPace = reviewPace;
    if (setupCompleted !== undefined) user.setupCompleted = setupCompleted;
    if (hifzStatus !== undefined) user.hifzStatus = hifzStatus;
    if (hifzDirection !== undefined) user.hifzDirection = hifzDirection;
    if (currentGoal !== undefined) user.currentGoal = currentGoal;
    if (dailyCapacity !== undefined) user.dailyCapacity = dailyCapacity;
    
    if (revisionIntensity !== undefined) {
      user.revisionIntensity = revisionIntensity;
      // Database Hard-Sync: Update progress model as well
      await Progress.findOneAndUpdate(
         { user: user._id },
         { revisionGoal: revisionIntensity }
      ).catch(err => console.error('Sync to Progress failed:', err));
    }

    await user.save();

    return res.status(200).json({
      success: true,
      message: 'Profile updated successfully',
      user: user.toObject()
    });
  } catch (error) {
    return next(error);
  }
};

/**
 * @desc    Change user password
 */
exports.changePassword = async (req, res, next) => {
  try {
    const { currentPassword, newPassword } = req.body;

    if (!currentPassword || !newPassword) {
      return res.status(400).json({
        success: false,
        message: 'Current password and new password are required.',
      });
    }

    if (newPassword.length < 6) {
      return res.status(400).json({
        success: false,
        message: 'New password must be at least 6 characters.',
      });
    }

    const user = await User.findById(req.user.userId).select('+passwordHash');

    if (!user) {
      return res.status(404).json({
        success: false,
        message: 'User not found',
      });
    }

    const isCurrentPasswordValid = await bcrypt.compare(currentPassword, user.passwordHash);

    if (!isCurrentPasswordValid) {
      return res.status(401).json({
        success: false,
        message: 'Current password is incorrect.',
      });
    }

    const isSamePassword = await bcrypt.compare(newPassword, user.passwordHash);

    if (isSamePassword) {
      return res.status(400).json({
        success: false,
        message: 'New password must be different from the current password.',
      });
    }

    user.passwordHash = await bcrypt.hash(newPassword, 12);
    // Changing the password ends every other session. The device doing the
    // change gets a fresh token in this response, so it stays signed in while
    // any other device holding an older token is signed out.
    user.tokenVersion = (user.tokenVersion || 0) + 1;
    await user.save();

    return res.status(200).json({
      success: true,
      message: 'Password changed successfully.',
      token: signUserToken(user),
    });
  } catch (error) {
    return next(error);
  }
};

/**
 * @desc    Delete the signed-in account and every row that belongs to it
 * @route   DELETE /api/user/account
 * @access  Private
 *
 * The password is asked for even though the caller already holds a token:
 * this is the one action in the app that cannot be undone, and a borrowed
 * session should not be enough to end someone's account.
 */
exports.deleteAccount = async (req, res, next) => {
  try {
    const password = String(req.body?.password || '');

    if (!password) {
      return res.status(400).json({
        success: false,
        message: 'Your password is required to delete the account.',
      });
    }

    const user = await User.findById(req.user.userId).select('+passwordHash');

    if (!user) {
      return res.status(404).json({ success: false, message: 'User not found' });
    }

    const matches = await bcrypt.compare(password, user.passwordHash);

    if (!matches) {
      return res.status(401).json({ success: false, message: 'That password is not correct.' });
    }

    const removed = await deleteAccountRows(user._id);

    return res.status(200).json({
      success: true,
      message: 'Your account and everything in it has been deleted.',
      removed,
    });
  } catch (error) {
    return next(error);
  }
};

/**
 * @desc    Record result of a random exam/test
 * @route   POST /api/user/exam-result
 * @access  Private
 */
exports.recordExamResult = async (req, res, next) => {
  try {
    const { juz, surah, status } = req.body;
    
    const user = await User.findById(req.user.userId);
    if (!user) {
      return res.status(404).json({
        success: false,
        message: 'User not found'
      });
    }

    // Update stats and history
    if (!user.examStats) user.examStats = { passed: 0, failed: 0 };
    
    if (status === 'PASSED') {
      user.examStats.passed += 1;
    } else {
      user.examStats.failed += 1;
    }

    user.examHistory.push({
      juz,
      surah,
      status,
      date: new Date()
    });

    await user.save();

    return res.status(200).json({
      success: true,
      stats: user.examStats
    });
  } catch (error) {
    return next(error);
  }
};
